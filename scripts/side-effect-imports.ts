/**
 * Imports without a name (`import '@pyreon/code/languages-all'`) work through
 * what the module does when it loads. A bundler drops such an import when the
 * package says that its files have no side effects, and only in a production
 * build: nothing fails before the app is deployed.
 *
 * `await import('…')` for an effect is not read; none of our texts has one.
 */
export interface PackageManifest {
  sideEffects?: unknown
  exports?: Record<string, string | Record<string, unknown>>
}

/** Written without a name in our texts, but not for something they do. */
const NO_EFFECT = new Set([
  '@pyreon/reactivity', // a comment in a lint rule about the shape of an import
  '@pyreon/rocketstyle', // brings type declarations into the theme package
  '@pyreon/sync', // the docs say what it does not load
])

// In injected code the import follows a written `\n`. The bundler's own message
// is none: Rolldown failed to resolve import "@pyreon/x".
const NAMELESS_IMPORT_RE = /(?<!resolve )(?:\b|\\n)import\s*\\?['"](@pyreon\/[\w./-]+)\\?['"]/g

/** The imports without a name in `text` that a production build drops, with the file to list. */
export function droppableImports(
  text: string,
  manifests: ReadonlyMap<string, PackageManifest>,
): { source: string; file: string }[] {
  const dropped: { source: string; file: string }[] = []
  for (const [, source = ''] of text.matchAll(NAMELESS_IMPORT_RE)) {
    const [scope, name, ...rest] = source.split('/')
    const manifest = manifests.get(`${scope}/${name}`)
    const entry = manifest?.exports?.[['.', ...rest].join('/')]
    if (!manifest || !entry || NO_EFFECT.has(source)) continue
    for (const file of typeof entry === 'string' ? [entry] : [entry.bun, entry.import]) {
      if (typeof file === 'string' && !keeps(manifest.sideEffects, file)) {
        dropped.push({ source, file })
      }
    }
  }

  return dropped
}

// `sideEffects` is a yes or no for the package, or a list of files and kinds of files (`**/*.css`).
function keeps(sideEffects: unknown, file: string): boolean {
  if (!Array.isArray(sideEffects)) return sideEffects !== false

  return sideEffects.some(
    (p: string) => p === file || (p.startsWith('**/*.') && file.endsWith(p.slice(4))),
  )
}
