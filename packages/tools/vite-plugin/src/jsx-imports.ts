/**
 * The imports of the canonical primitives (`<Stack>`, `<For>`) that a module
 * uses without importing them.
 */
import { type ImportDeclaration, type Program, Visitor } from 'oxc-parser'
import type { ModuleSyntax } from './module-syntax'
import { declarationOf, type Scope, trackScopes } from './scopes'
import type { TextEdit } from './source-map-chain'

/**
 * The pass that imports the canonical primitives a module uses as bare JSX
 * tags. The same `.tsx` file then works on the web, where a tag needs its
 * import, and in the native compiler, which knows these tags by name.
 *
 * Only a tag that nothing in its scope declares is imported: a `Text` from
 * another package, a component of that name in the file or a parameter called
 * `Text` is what the author meant. An `import type` does not count: nothing of
 * it is left at runtime. The names join an existing
 * `import { … } from '<source>'`, or get a line of their own at the top.
 */
export function createPrimitiveImports(
  mappings: readonly { readonly source: string; readonly names: readonly string[] }[],
): (module: ModuleSyntax) => TextEdit[] {
  // The first mapping wins when two of them list a name.
  const sourceOf = new Map<string, string>()
  for (const { source, names } of mappings) {
    for (const name of names) if (!sourceOf.has(name)) sourceOf.set(name, source)
  }
  if (sourceOf.size === 0) return () => []
  const names = [...sourceOf.keys()].map(escapeRegex).join('|')
  // With a comment before the name the tree has to say which name it is.
  const mayUse = new RegExp(String.raw`<\s*(?:/[/*]|(?:${names})(?![\w$]))`)

  return (module) => {
    if (!mayUse.test(module.code) || !module.program) return []
    const tags = undeclaredTags(module.program, sourceOf)

    return tags.size > 0 ? importEdits(module.code, module.program, tags, sourceOf) : []
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function importEdits(
  code: string,
  program: Program,
  tags: ReadonlySet<string>,
  sourceOf: ReadonlyMap<string, string>,
): TextEdit[] {
  const edits: TextEdit[] = []
  let newLines = ''
  for (const source of new Set(sourceOf.values())) {
    const names = [...tags].filter((name) => sourceOf.get(name) === source)
    if (names.length === 0) continue
    const existing = namedImportOf(program, source)
    const all = [...names, ...(existing?.specifiers.map((s) => code.slice(s.start, s.end)) ?? [])]
    const text = `import { ${all.sort().join(', ')} } from '${source}'`
    if (existing) edits.push({ start: existing.start, end: existing.source.end, text })
    // Each new line goes above the ones added before it.
    else newLines = `${text}\n${newLines}`
  }
  if (newLines) edits.push({ start: 0, end: 0, text: newLines })

  return edits
}

/** The first `import { … } from '<source>'` of values, with nothing but names in it. */
function namedImportOf(program: Program, source: string): ImportDeclaration | undefined {
  return program.body.find(
    (s): s is ImportDeclaration =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      s.source.value === source &&
      s.specifiers.length > 0 &&
      s.specifiers.every((sp) => sp.type === 'ImportSpecifier'),
  )
}

/** The JSX tags out of `wanted` that no scope around them declares. */
function undeclaredTags(program: Program, wanted: ReadonlyMap<string, string>): Set<string> {
  const scopes = trackScopes()
  const tags: { name: string; scope: Scope }[] = []
  new Visitor({
    ...scopes.visitor,
    JSXOpeningElement({ name }) {
      if (name.type === 'JSXIdentifier' && wanted.has(name.name)) {
        tags.push({ name: name.name, scope: scopes.current() })
      }
    },
  }).visit(program)

  return new Set(tags.filter((t) => !declarationOf(t.name, t.scope)).map((t) => t.name))
}
