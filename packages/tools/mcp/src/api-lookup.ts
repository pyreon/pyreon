/**
 * Symbol lookup for `get_api`.
 *
 * Many API-reference entries document several symbols at once under a
 * combined key: `router/notFound / NotFoundBoundary`,
 * `machine/Machine.onExit / onEnter / onTransition / onDone`. An exact-key
 * lookup could not find `notFound` — the symbol the scaffolded guidance tells
 * assistants to use. Every key is therefore indexed under each name it
 * documents, and a lookup returns the combined entry.
 */

/**
 * The names one reference key documents, without the package: `notFound`,
 * `NotFoundBoundary` for `router/notFound / NotFoundBoundary`. A part that
 * carries a `Type.` prefix lends it to the parts after it
 * (`Machine.onExit / onEnter` → `Machine.onEnter` too), and a parenthesised
 * list contributes its members (`Final states (final / isFinal)` → `final`).
 * A descriptive part (`Persistence subpath re-exports`) is kept whole: its
 * last word is not a symbol name.
 */
export function apiKeyNames(key: string): string[] {
  const slash = key.indexOf('/')
  const symbolPart = slash === -1 ? key : key.slice(slash + 1)
  const parts = symbolPart.split(' / ').map((p) => p.trim())
  const names = new Set<string>([symbolPart])
  const prefix = /^([A-Za-z_$][\w$]*)\./.exec(parts[0] ?? '')?.[1]
  for (const part of parts) {
    names.add(part)
    const inList = /[()]/.test(part) || !/\s/.test(part)
    const token = inList ? part.replace(/[()]/g, ' ').trim().split(/\s+/).pop() : undefined
    if (token) names.add(token)
    if (prefix !== undefined && token && !token.includes('.')) names.add(`${prefix}.${token}`)
  }

  return [...names].filter((n) => n.length > 0)
}

export interface ApiLookupIndex<E> {
  /** The entry for `pkg` + `symbol`, and the reference key it is filed under. */
  find(pkg: string, symbol: string): { key: string; entry: E } | undefined
  /** Up to `limit` keys whose package or names contain `symbol`, same package first. */
  suggest(pkg: string, symbol: string, limit?: number): string[]
}

/**
 * The package part of a `get_api` request: `@pyreon/router`, ` Router `,
 * `@PYREON/router` and a subpath like `server/client` or `core/plain` all
 * become the reference's package (`router`, `server`, `core`).
 */
export function normalizeApiPackage(pkg: string): string {
  return pkg.trim().replace(/^@pyreon\//i, '').split('/')[0]!.toLowerCase()
}

export function buildApiLookup<E>(reference: Readonly<Record<string, E>>): ApiLookupIndex<E> {
  const exact = new Map<string, string>()
  const folded = new Map<string, string>()
  for (const key of Object.keys(reference)) {
    const pkg = key.slice(0, Math.max(0, key.indexOf('/')))
    for (const name of apiKeyNames(key)) {
      const k = `${pkg}/${name}`
      // A key documenting the symbol on its own wins over a combined one.
      if (!exact.has(k) || key === k) exact.set(k, key)
      if (!folded.has(k.toLowerCase())) folded.set(k.toLowerCase(), key)
    }
  }

  return {
    find(pkg, symbol) {
      const k = `${normalizeApiPackage(pkg)}/${symbol.trim()}`
      const key = exact.get(k) ?? folded.get(k.toLowerCase())
      if (key === undefined) return undefined
      const entry = reference[key]

      return entry === undefined ? undefined : { key, entry }
    },
    suggest(pkg, symbol, limit = 5) {
      const q = symbol.trim().toLowerCase()
      const p = normalizeApiPackage(pkg)
      const hits = Object.keys(reference).filter((k) => q.length > 0 && k.toLowerCase().includes(q))
      hits.sort((a, b) => Number(!a.startsWith(`${p}/`)) - Number(!b.startsWith(`${p}/`)))

      return hits.slice(0, limit)
    },
  }
}
