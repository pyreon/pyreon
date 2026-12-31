import type { Fix, Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'
import { COMPAT_LAYERS } from '../../utils/compat-layer'
import { isTestFile } from '../../utils/file-roles'
import { replaceExpression } from '../../utils/fix'
import { isProjectDependency } from '../../utils/project-deps'
import { countBindings } from '../../utils/signal-bindings'

const insertAt = (offset: number, replacement: string): Fix => ({
  span: { start: offset, end: offset },
  replacement,
})

/**
 * `pyreon/prefer-isserver` — prefer the canonical `isServer` / `isClient`
 * environment primitives from `@pyreon/reactivity` over hand-rolled
 * `typeof window` / `typeof document` checks.
 *
 * `@pyreon/reactivity` exports `isServer` (`typeof document === 'undefined'`)
 * and `isClient` (its inverse) as the single source of truth for SSR
 * detection (PR #1503). Before that, packages each rolled their own
 * `const isBrowser = typeof window !== 'undefined'` — and they DISAGREED
 * on the discriminator (`window` vs `document`), so env-detection behaviour
 * varied by package. `typeof document` ("is there a DOM") is the reliable
 * test; `typeof window` misreports environments where `window` is polyfilled
 * but there's no DOM. The primitive fixes both the drift and the semantics.
 *
 * This rule nudges toward the primitive. It is a `recommended`-level **warn**
 * (advisory, never fails the errors-only Pyreon Lint Gate) and **self-gates
 * on the project depending on `@pyreon/reactivity` / `@pyreon/core`**, so it
 * stays silent in non-Pyreon projects that legitimately use `typeof window`
 * for their own feature detection.
 *
 * Flags the env-detection idiom specifically — `typeof window`/`typeof
 * document` compared to `'undefined'` (either order, `===`/`!==`/`==`/`!=`).
 * It does NOT touch `typeof window.foo` (typeof applied to a member access,
 * i.e. genuine feature detection) — only the bare `window` / `document`
 * identifier.
 *
 * Auto-fixable, as ONE multi-edit fix: the check is rewritten to `isServer` /
 * `isClient` AND the import is added in the same fix (extending an existing
 * `import { … } from '@pyreon/reactivity'`, or inserting a new one after the
 * last import). `applyFixes` applies a multi-edit fix whole or not at all, so
 * a file is never left with the rewritten check but no import. When the import
 * cannot be added without changing something else — a namespace, default,
 * type-only or side-effect import, a file that binds `isServer` itself, a first
 * line that has to stay first — the diagnostic is reported WITHOUT a fix.
 *
 * The reactivity module that DEFINES the primitives is exempt (it can't
 * import them from itself).
 */
export const preferIsServer: Rule = {
  meta: {
    id: 'pyreon/prefer-isserver',
    category: 'ssr',
    description:
      "Prefer `isServer` / `isClient` from `@pyreon/reactivity` over hand-rolled `typeof window` / `typeof document` checks — they single-source SSR detection (PR #1503) and use the reliable `typeof document` discriminator. Recommended-level warn, gated on the project depending on @pyreon/reactivity.",
    severity: 'warn',
    fixable: true,
    // A file of a framework imports nothing from Pyreon. `typeof window` is the way there.
    notInCompat: COMPAT_LAYERS,
  },
  create(context) {
    const filePath = context.getFilePath()

    if (isTestFile(filePath)) return {}

    // Self-gate: only nudge toward the Pyreon primitive in projects that
    // actually depend on it (zero noise in non-Pyreon code).
    if (
      !isProjectDependency(filePath, '@pyreon/reactivity') &&
      !isProjectDependency(filePath, '@pyreon/core')
    ) {
      return {}
    }

    // Exempt the module that DEFINES the primitives — it can't import them
    // from itself, and its `typeof document === 'undefined'` IS the canonical
    // implementation.
    if (/export\s+(?:const|let|function)\s+is(?:Server|Client)\b/.test(context.getSourceText())) {
      return {}
    }

    /**
     * Classify a `typeof window/document <op> 'undefined'` env check.
     * Returns the primitive that should replace it, or null if not a match.
     * Handles either operand order and both equality operators.
     */
    function envCheckKind(node: any): 'isServer' | 'isClient' | null {
      if (node?.type !== 'BinaryExpression') return null
      const op = node.operator
      if (op !== '===' && op !== '!==' && op !== '==' && op !== '!=') return null

      const typeofIdent = (n: any): string | null =>
        n?.type === 'UnaryExpression' &&
        n.operator === 'typeof' &&
        n.argument?.type === 'Identifier'
          ? n.argument.name
          : null
      const isUndefinedLiteral = (n: any): boolean =>
        (n?.type === 'Literal' || n?.type === 'StringLiteral') && n.value === 'undefined'

      // The typeof can be on either side (`typeof window !== 'undefined'` or the
      // yoda form `'undefined' !== typeof window`).
      let name = typeofIdent(node.left)
      let other = node.right
      if (name == null) {
        name = typeofIdent(node.right)
        other = node.left
      }
      if (name !== 'window' && name !== 'document') return null
      if (!isUndefinedLiteral(other)) return null

      // `!==` / `!=` → "X is defined" → client. `===` / `==` → "X is undefined" → server.
      const isDefinedCheck = op === '!==' || op === '!='

      return isDefinedCheck ? 'isClient' : 'isServer'
    }

    let program: any

    /**
     * What the check becomes: the local name of `kind`, and the edits that
     * import it. `null` when the import cannot be added safely; the finding
     * is then reported without a fix.
     */
    function resolvePrimitive(kind: 'isServer' | 'isClient'): { name: string; edits: Fix[] } | null {
      const imports = program.body.filter((node: any) => node.type === 'ImportDeclaration')
      const existing = imports.find((node: any) => node.source.value === '@pyreon/reactivity')
      const specifiers: any[] = existing?.specifiers ?? []
      const imported = specifiers.find((spec) => spec.imported?.name === kind)
      const isUsable = imported && existing.importKind !== 'type' && imported.importKind !== 'type'
      const name = isUsable ? imported.local.name : kind
      // The file binds the name itself, e.g. `const isServer = typeof document === 'undefined'`
      // or a parameter `isServer`: the check may be where the name means that.
      if (countBindings(program, name) > (isUsable ? 1 : 0)) return null
      if (isUsable) return { name, edits: [] }
      if (existing) {
        const last = specifiers.at(-1)
        const isNamed = specifiers.every((spec) => spec.type === 'ImportSpecifier')
        if (!last || !isNamed || existing.importKind === 'type') return null

        return { name: kind, edits: [insertAt(last.end, `, ${kind}`)] }
      }
      const edit = newImport(imports.at(-1), `import { ${kind} } from '@pyreon/reactivity'`)

      return edit && { name: kind, edits: [edit] }
    }

    /** Add `statement` on its own line after the last import, or at the top of the file. */
    function newImport(lastImport: any, statement: string): Fix | null {
      const source = context.getSourceText()
      if (/\.c[jt]s$/.test(filePath)) return null
      if (lastImport) {
        // The rest of the line can only be a comment, which stays with its import.
        const rest = /^[ \t]*(?:\/\/[^\r\n]*)?(?=\r?\n|$)/.exec(source.slice(lastImport.end))
        const newline = source.startsWith('\r\n', lastImport.end + (rest?.[0].length ?? 0)) ? '\r\n' : '\n'

        return rest && insertAt(lastImport.end + rest[0].length, `${newline}${statement}`)
      }
      // A `#!` line, a directive or a comment like `// @ts-nocheck` has to stay first.
      const first = program.body[0]
      if (first.directive !== undefined || source.slice(0, first.start).trim() !== '') return null

      return insertAt(0, `${statement}\n`)
    }

    const callbacks: VisitorCallbacks = {
      Program(node: any) {
        program = node
      },
      BinaryExpression(node: any) {
        const kind = envCheckKind(node)
        if (!kind) return
        const span = getSpan(node)

        // The import edit rides on EVERY occurrence rather than only the
        // first. `applyFixes` defers overlapping fixes, so exactly one lands
        // per pass and the file is never left with a rewritten check and no
        // import — converging over passes is the safe trade.
        const primitive = resolvePrimitive(kind)
        const replaced =
          primitive && replaceExpression(context.getSourceText(), program, node, primitive.name)

        context.report({
          message: `Prefer \`${kind}\` from \`@pyreon/reactivity\` over a hand-rolled \`typeof window/document\` check. The canonical env primitives (\`isServer = typeof document === 'undefined'\`, \`isClient\` its inverse) single-source SSR detection and use the reliable \`typeof document\` discriminator (\`typeof window\` misreports DOM-less environments where \`window\` is polyfilled). Import \`{ ${kind} }\` from \`@pyreon/reactivity\` and use it directly.`,
          span,
          ...(primitive && replaced && { fix: [replaced, ...primitive.edits] }),
        })
      },
    }

    return callbacks
  },
}
