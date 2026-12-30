import { promises as fs } from 'node:fs'
import path from 'node:path'

// ─── src/mdx convention scanner ───────────────────────────────────────────
//
// Walks `<root>/src/mdx/**/*.{ts,tsx,js,jsx}` and discovers component
// exports — the dropped-file convention so users don't have to wire
// components in `vite.config.ts`. Returns a map from PascalCase
// component name → import path.
//
// Resolution rules (PascalCase = uppercase first letter):
//
//   1. The file's `default export` becomes a component named after the
//      file's basename if PascalCase (e.g. `Playground.tsx` → name
//      `Playground`); otherwise the default export is skipped.
//
//   2. Every PascalCase named export (`export const Note = ...`,
//      `export function Card(...) {}`) becomes a component with that
//      name. The file's basename does not factor in.
//
//   3. `_`-prefixed files are EXCLUDED (`_internal.tsx` is the escape
//      hatch for `defineComponents` bundles per the design).
//
//   4. Nested subdirectories are walked recursively. Component names
//      MUST be unique across the entire `src/mdx/` tree — duplicates
//      produce a `ScanDuplicate` finding so the build can fail loud.
//
// The scanner is intentionally syntactic — no TypeScript type-checking,
// no `import` resolution — same shape as the islands-audit scanner
// (which works well at island scale and stays fast for big trees).

export interface ScannedComponent {
  /** PascalCase component name. */
  name: string
  /** Absolute file path. */
  filePath: string
  /** Export kind. `default` means the file's default export should be
   *  imported with `import Name from path`; `named` means
   *  `import { Name } from path`. */
  kind: 'default' | 'named'
}

export interface ScanDuplicate {
  name: string
  files: string[]
}

export interface ScanResult {
  components: ScannedComponent[]
  duplicates: ScanDuplicate[]
  /** Absolute file paths that contribute components — useful for HMR
   *  invalidation. */
  files: string[]
  /**
   * Anonymous default exports whose file name is not a valid component
   * identifier (`My-Widget.tsx`): not exposed, and reported so the author
   * renames the file or names the function. Markdown could not reference
   * them anyway (`<My-Widget>` is an intrinsic element in JSX).
   */
  rejected?: Array<{ name: string; filePath: string }>
}

/**
 * Scan `<root>/src/mdx/` and return discovered components + any name
 * collisions. Convenience wrapper for the standard convention layout —
 * `scanMdxDir(dir)` does the actual work.
 */
export function scanMdxComponents(root: string): Promise<ScanResult> {
  return scanMdxDir(path.join(root, 'src', 'mdx'))
}

/**
 * Walk an explicit `src/mdx`-equivalent directory and return discovered
 * components + collisions. Returns an empty result when the directory
 * doesn't exist — that's the supported convention for projects that
 * don't use MDX components.
 */
export async function scanMdxDir(dir: string): Promise<ScanResult> {
  let stat
  try {
    stat = await fs.stat(dir)
  } catch {
    return { components: [], duplicates: [], files: [] }
  }
  if (!stat.isDirectory()) return { components: [], duplicates: [], files: [] }
  const entries = await findSourceFiles(dir)

  const byName = new Map<string, ScannedComponent[]>()
  const files: string[] = []
  const rejected: Array<{ name: string; filePath: string }> = []
  for (const filePath of entries) {
    const basename = path.basename(filePath)
    if (basename.startsWith('_')) continue
    const source = await fs.readFile(filePath, 'utf8')
    const found = extractPascalExports(source, filePath, (name) => rejected.push({ name, filePath }))
    if (found.length === 0) continue
    files.push(filePath)
    for (const comp of found) {
      const list = byName.get(comp.name) ?? []
      list.push(comp)
      byName.set(comp.name, list)
    }
  }

  const components: ScannedComponent[] = []
  const duplicates: ScanDuplicate[] = []
  for (const [name, list] of byName) {
    if (list.length === 1) {
      components.push(list[0]!)
    } else {
      duplicates.push({ name, files: list.map((c) => c.filePath).sort() })
      // Keep the FIRST occurrence so the rest of the build can proceed;
      // the duplicate warning is emitted separately so the user can
      // see ALL collisions, not just the first.
      components.push(list[0]!)
    }
  }
  components.sort((a, b) => a.name.localeCompare(b.name))
  duplicates.sort((a, b) => a.name.localeCompare(b.name))
  return { components, duplicates, files: files.sort(), rejected }
}

const SOURCE_FILE = /\.(?:ts|tsx|js|jsx)$/

/** A component name usable as a JSX tag and as a binding in generated code. */
const COMPONENT_IDENTIFIER = /^[A-Z][A-Za-z0-9_$]*$/

/**
 * Every `.ts` / `.tsx` / `.js` / `.jsx` file under `dir`, recursively, as
 * absolute forward-slash paths in sorted order.
 *
 * First-party replacement for the `fast-glob` call this used
 * (`**\/*.{ts,tsx,js,jsx}` with `dot: false`, `onlyFiles`, `absolute`),
 * matching its semantics: dot-prefixed files AND directories are skipped,
 * symlinks are followed (a symlinked directory is walked, a symlinked file
 * is included), a broken symlink is ignored, and paths use `/` on every
 * platform — they are spliced into `import` specifiers. Two things are
 * stricter than fast-glob: the result is SORTED (fast-glob's order is
 * unspecified, and the first file wins a duplicate component name, so the
 * winner is now deterministic), and a symlink that points back at one of
 * its own ancestors (a cycle) is not followed.
 */
export async function findSourceFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  // Real paths of the directories on the CURRENT descent path — a cycle
  // guard only. Two separate links to one directory are both walked, as
  // fast-glob did, so a component reachable twice still reports as a
  // duplicate instead of being silently deduplicated.
  const ancestors: string[] = []
  const walk = async (current: string): Promise<void> => {
    let real: string
    try {
      real = await fs.realpath(current)
    } catch {
      return
    }
    if (ancestors.includes(real)) return
    ancestors.push(real)
    const entries = await fs.readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(current, entry.name)
      let isDir = entry.isDirectory()
      let isFile = entry.isFile()
      if (entry.isSymbolicLink()) {
        try {
          const target = await fs.stat(full)
          isDir = target.isDirectory()
          isFile = target.isFile()
        } catch {
          continue // broken link
        }
      }
      if (isDir) await walk(full)
      else if (isFile && SOURCE_FILE.test(entry.name)) {
        out.push(path.resolve(full).split(path.sep).join('/'))
      }
    }
    ancestors.pop()
  }
  await walk(dir)
  return out.sort()
}

/**
 * Extract PascalCase exports from a source file. Syntactic regex match
 * — fast, robust enough for the convention scanner's purposes.
 *
 * Matches:
 *   - `export default function FooBar() {...}` → named `FooBar` (default
 *     export, but the name is taken from the function name).
 *   - `export default FooBar` → named `FooBar` (re-exporting an
 *     existing binding).
 *   - `export default function() {...}` / `export default () => …` →
 *     name taken from the file's basename if PascalCase.
 *   - `export const FooBar = ...`
 *   - `export function FooBar(...) {...}`
 *   - `export { FooBar }` and `export { FooBar as default }`
 *
 * @internal exported for testing
 */
export function extractPascalExports(
  source: string,
  filePath: string,
  onRejected?: (name: string) => void,
): ScannedComponent[] {
  const result: ScannedComponent[] = []
  const seen = new Set<string>()
  const basenameStem = path.basename(filePath).replace(/\.[^.]+$/, '')

  const push = (name: string, kind: ScannedComponent['kind']) => {
    if (!isPascalCase(name)) return
    if (seen.has(name)) return
    seen.add(name)
    result.push({ name, filePath, kind })
  }

  // Default export forms.
  // 1) `export default function Name(...) {`
  for (const m of source.matchAll(/export\s+default\s+function\s+([A-Z][A-Za-z0-9_$]*)/g)) {
    push(m[1]!, 'default')
  }
  // 2) `export default Name` (re-export of a named binding).
  for (const m of source.matchAll(
    /export\s+default\s+([A-Z][A-Za-z0-9_$]*)\s*[;\n]/g,
  )) {
    push(m[1]!, 'default')
  }
  // 3) `export default (props) => …` / `function() {` / `class {` — anonymous;
  //    fall back to the file's basename stem when PascalCase.
  //    The stem must be a whole identifier: it becomes a binding name in the
  //    generated components module (`My-Widget` used to break its parse).
  if (
    /export\s+default\s+(function\s*\(|class\s*\{|\(|\{|async\s+\()/.test(source)
    && isPascalCase(basenameStem)
    && !seen.has(basenameStem)
  ) {
    if (COMPONENT_IDENTIFIER.test(basenameStem)) push(basenameStem, 'default')
    else onRejected?.(basenameStem)
  }

  // Named exports.
  // `export const Name = ...` / `export let Name = ...` / `export var Name = ...`
  for (const m of source.matchAll(
    /export\s+(?:const|let|var)\s+([A-Z][A-Za-z0-9_$]*)/g,
  )) {
    push(m[1]!, 'named')
  }
  // `export function Name(...) {}`
  for (const m of source.matchAll(
    /export\s+function\s+([A-Z][A-Za-z0-9_$]*)/g,
  )) {
    push(m[1]!, 'named')
  }
  // `export { Name }` / `export { Name as default }` — strip braces.
  for (const m of source.matchAll(/export\s*\{([^}]+)\}/g)) {
    const body = m[1]!
    for (const piece of body.split(',')) {
      const trimmed = piece.trim()
      // `Foo as default` → Foo becomes the default export
      const asDefaultMatch = trimmed.match(/^([A-Z][A-Za-z0-9_$]*)\s+as\s+default$/)
      if (asDefaultMatch) {
        push(asDefaultMatch[1]!, 'default')
        continue
      }
      // `Foo as Bar` → name is `Bar`
      const asAlias = trimmed.match(/^[A-Za-z0-9_$]+\s+as\s+([A-Z][A-Za-z0-9_$]*)$/)
      if (asAlias) {
        push(asAlias[1]!, 'named')
        continue
      }
      // `Foo` → name is `Foo`
      const bare = trimmed.match(/^([A-Z][A-Za-z0-9_$]*)$/)
      if (bare) {
        push(bare[1]!, 'named')
      }
    }
  }

  return result
}

/** Whether a string starts with an uppercase ASCII letter. */
export function isPascalCase(s: string): boolean {
  return s.length > 0 && s[0]! >= 'A' && s[0]! <= 'Z'
}

/**
 * Render the virtual module body from a scan result. Each component
 * gets a separate import line + the module re-exports them all.
 *
 * @internal exported for testing
 */
/**
 * The set of built-in component names that ship with
 * `@pyreon/zero-content` and MUST be re-exported by the virtual module
 * alongside any user-scanned components. The markdown compiler's
 * `emitJsx` references these by bare name (e.g. `<CodeBlock>` for
 * highlighted fenced code, `<Callout>` for `::: tip` blocks) and
 * registers them via `mdxComponentRef` — `compileMarkdown` then emits
 * `import { CodeBlock } from 'virtual:zero-content/components'` at
 * the top of the compiled `.tsx`. Without this re-export the
 * compiled module fails with `"CodeBlock" is not exported by
 * "virtual:zero-content/components"`.
 */
// Imported from `_shared/built-ins` — single source of truth shared with
// `mdx-scan/validate.ts` so the validator's "did you mean…?" suggestions
// and the virtual-module re-export stay in lock-step.
//
// Previously this was a local `const ['Callout', 'CodeGroup', 'CodeBlock']`
// while `validate.ts` carried its own `['Callout', 'CodeBlock', 'CodeGroup']`
// — silent drift waiting to happen when a new built-in lands.
import { BUILT_IN_COMPONENTS } from '../_shared/built-ins'

export function renderVirtualModule(scan: ScanResult): string {
  const imports: string[] = []
  const names: string[] = []
  let idx = 0

  // User-scanned components win when their PascalCase name collides
  // with a built-in (`Playground.tsx` in `src/mdx/` overrides the
  // built-in `<Playground>`). This is the documented escape hatch
  // for projects that want a custom Playground / PackageBadge / etc.
  const scannedNames = new Set(scan.components.map((c) => c.name))
  const builtInsToExport = BUILT_IN_COMPONENTS.filter(
    (n) => !scannedNames.has(n),
  )

  // Always re-export the built-ins users HAVEN'T overridden. Aliased
  // via `__b<N>` so the local binding is internal — the public name
  // is the export at the bottom of the file.
  for (const name of builtInsToExport) {
    const alias = `__b${idx++}`
    imports.push(`import { ${name} as ${alias} } from '@pyreon/zero-content'`)
    names.push(`${name}: ${alias}`)
  }

  for (const comp of scan.components) {
    const alias = `__c${idx++}`
    const spec = JSON.stringify(comp.filePath)
    imports.push(
      comp.kind === 'default'
        ? `import ${alias} from ${spec}`
        : `import { ${comp.name} as ${alias} } from ${spec}`,
    )
    names.push(`${comp.name}: ${alias}`)
  }

  const allNames = [
    ...builtInsToExport,
    ...scan.components.map((c) => c.name),
  ]

  return `// Auto-generated by @pyreon/zero-content. Do not edit.
${imports.join('\n')}

const __components = { ${names.join(', ')} }

export const __components_meta__ = ${JSON.stringify(allNames)}

export default __components

${allNames.map((n) => `export const ${n} = __components.${n}`).join('\n')}
`
}

/**
 * PR-G audit C3 — render a single-component virtual sub-module body.
 *
 * The compiled markdown imports each referenced component from
 * `virtual:zero-content/components/<Name>` instead of the barrel.
 * Vite invalidates each sub-module independently when the source
 * file changes, so editing one `src/mdx/Foo.tsx` only invalidates
 * pages that imported `Foo` — not every `.md` in the project (the
 * pre-fix barrel cascade).
 *
 * The sub-module is a thin re-export of the barrel's named binding.
 * That keeps the actual import resolution + scanner duplicate handling
 * + identity guarantees on the barrel (one canonical instance per
 * component), while letting Vite's module graph have a finer-grained
 * invalidation node per component name.
 *
 * A page of markdown does not go through the Pyreon compiler, which asks for
 * `trackVisitorChanges()` where an app uses a form field. The `<textarea>`s of the
 * `<Playground>` are ones, so its module asks, in the browser.
 *
 * @internal exported for testing
 */
export function renderPerComponentVirtual(name: string, isServer = false): string {
  const setup =
    name === 'Playground' && !isServer
      ? "import { trackVisitorChanges } from '@pyreon/runtime-dom'\ntrackVisitorChanges()\n"
      : ''

  return `// Auto-generated by @pyreon/zero-content. Do not edit.
// Per-component re-export — see scanner.ts:renderPerComponentVirtual.
export { ${name} } from 'virtual:zero-content/components'
${setup}`
}
