/**
 * Bake the node-only RPC answers into a static payload.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * Two of the workbench's panels are answered by NODE, over the `atlas dev` RPC
 * channel, because they cannot run in a page: `source` reads a file, and `lens`
 * pulls in the TypeScript compiler API + oxc. A static build has no server, so
 * on a deployed site both would fail — the Docs view's source block would sit
 * at "Show source" forever and the Reactivity Lens would report itself
 * unavailable.
 *
 * That failure mode is the dangerous kind: the site LOOKS complete. Every other
 * panel works, so nothing announces that the two most valuable views are dark.
 * So the build precomputes both, per component, and ships the answers as data.
 *
 * ── Why it calls the real methods ─────────────────────────────────────────
 *
 * The payload is produced by invoking THE SAME `builtinMethods` the dev server
 * serves, not by a second implementation that reads files and runs the analyzer
 * again. A parallel implementation is a divergence factory: the static site
 * would answer subtly differently from `atlas dev`, and the difference would
 * show up as "the deployed docs disagree with my editor" long after the cause.
 *
 * ── Failures are baked too ────────────────────────────────────────────────
 *
 * A component whose lens cannot be computed (no `@pyreon/compiler` installed, a
 * file that no longer parses) records the REASON. Without that the client falls
 * through to a fetch that cannot succeed, and the user reads a network error
 * about a request that was never going to work — instead of the actual reason,
 * which is actionable.
 */
import { createHash } from 'node:crypto'
import { sep } from 'node:path'
import { stringifyLoaderDataForScript } from '@pyreon/router'
import type { RpcMethod } from '../dev/plugin'

/**
 * `method → component name → result`.
 *
 * A method taking no component (the `components` probe) is stored under the
 * empty-string key, which is what `String(params.component ?? '')` produces on
 * the client — so one lookup shape covers both.
 */
export type BakedRpc = Record<string, Record<string, unknown>>

/** A baked failure. Distinguishable from a legitimate result by the brand. */
export interface BakedRpcError {
  __atlasRpcError: string
}

export function isBakedRpcError(value: unknown): value is BakedRpcError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as BakedRpcError).__atlasRpcError === 'string'
  )
}

export interface BakeOptions {
  /** The dev server's methods — invoked verbatim, never reimplemented. */
  methods: Record<string, RpcMethod>
  /** Component names to bake per-component methods for. */
  components: readonly string[]
  /**
   * Which methods take a `{ component }` parameter. Everything else is called
   * once with no params.
   */
  perComponent?: readonly string[]
  /** Receives a one-line note for each baked failure (defaults to silence). */
  onWarn?: (message: string) => void
}

const DEFAULT_PER_COMPONENT = ['source', 'lens'] as const

/**
 * Invoke each method for each component and collect the answers.
 *
 * Sequential on purpose. `lens` runs the TypeScript compiler; a hundred of them
 * in parallel is a hundred concurrent programs, which on a real design system
 * is how a build turns into an OOM rather than a speedup. The whole pass is a
 * few seconds even on a large catalog, and it runs once per build.
 */
export async function bakeRpc(options: BakeOptions): Promise<BakedRpc> {
  const perComponent = options.perComponent ?? DEFAULT_PER_COMPONENT
  const baked: BakedRpc = {}

  for (const [method, fn] of Object.entries(options.methods)) {
    const slot: Record<string, unknown> = {}
    baked[method] = slot

    if (!perComponent.includes(method)) {
      // A no-parameter method (the `components` probe). A failure here is not
      // worth a warning — nothing in the UI depends on it.
      try {
        slot[''] = await fn({})
      } catch {
        /* not baked; the client reports it unavailable */
      }
      continue
    }

    for (const component of options.components) {
      try {
        slot[component] = await fn({ component })
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err)
        slot[component] = { __atlasRpcError: reason } satisfies BakedRpcError
        options.onWarn?.(`atlas build: ${method}(${component}) — ${reason}`)
      }
    }
  }

  return baked
}

/**
 * The `<script>` that installs the payload before the workbench boots.
 *
 * Emitted as a separate leading script rather than folded into the entry
 * module: the entry is an ES module and therefore deferred, so anything it
 * imports could already have read the global. Installing it first makes the
 * ordering explicit rather than incidental.
 *
 * Serialized with `stringifyLoaderDataForScript` from `@pyreon/router` — the
 * one funnel for every state payload Pyreon embeds as an EXECUTABLE script:
 *
 * - The payload carries COMPONENT SOURCE, so a component whose source contains
 *   the literal `</script>` (or `<!--`) would otherwise close this tag and
 *   inject the rest of the file as markup. The helper neutralizes the whole
 *   `<` class plus U+2028 / U+2029.
 * - The script evaluates a JS OBJECT LITERAL, where a `"__proto__":` key SETS
 *   THE PROTOTYPE instead of creating the key. Component names and RPC answers
 *   are user-shaped (a component, prop or story literally named `__proto__`),
 *   so a bare `JSON.stringify` would drop that key on the page and let every
 *   missing-key lookup on the map inherit the smuggled fields — while the
 *   per-component `.json` files (read with `JSON.parse`) kept it. The helper
 *   rewrites that key to the computed `["__proto__"]`, so the evaluated value
 *   is deep-equal to `JSON.parse` of the JSON.
 */
export function bakedRpcScript(baked: BakedRpc): string {
  const json = stringifyLoaderDataForScript(baked)
  return `<script>globalThis.__ATLAS_STATIC_RPC__ = ${json}</script>`
}


/** Where the per-component answers live, relative to the site's base. */
export const BAKED_RPC_DIR = '_atlas/rpc/'

/** The split payload: what stays inline, and what is fetched on demand. */
export interface SplitBakedRpc {
  /** Answers with no component parameter. Small, so they stay in the page. */
  inline: BakedRpc
  /** `<file>.json` → `{ [method]: answer }` for one component. */
  files: Map<string, Record<string, unknown>>
  /** Component key → the file holding its answers. Written as `index.json`. */
  index: Record<string, string>
}

/**
 * Split the payload so each page carries only what it needs.
 *
 * Inlining everything put every component's source and Lens answer into the
 * shell, and the shell is copied to every component page: 1.4 MB of inline
 * script per page on `ui-components`, about 150 MB of HTML, none of it
 * cacheable across pages. Per-component files are fetched once, when that
 * component's panel asks, and cached by the browser like any asset.
 *
 * `root` is stripped from every string on the way out. The answers carry
 * absolute file paths from the build machine, and a public deploy should not
 * publish the author's directory layout.
 */
export function splitBakedRpc(baked: BakedRpc, root: string): SplitBakedRpc {
  const inline: BakedRpc = {}
  const byComponent = new Map<string, Record<string, unknown>>()
  for (const [method, slot] of Object.entries(baked)) {
    for (const [key, value] of Object.entries(slot)) {
      const clean = relativizePaths(value, root)
      if (key === '') {
        ;(inline[method] ??= {})[key] = clean
        continue
      }
      let entry = byComponent.get(key)
      if (!entry) {
        entry = {}
        byComponent.set(key, entry)
      }
      entry[method] = clean
    }
  }
  const files = new Map<string, Record<string, unknown>>()
  const index: Record<string, string> = {}
  for (const [key, entry] of byComponent) {
    // Hashed rather than slugged: keys carry `/` (`Core/Button`) and case, and a
    // file name derived from them would need its own escaping rules.
    const file = `${createHash('sha256').update(key).digest('hex').slice(0, 16)}.json`
    files.set(file, entry)
    index[key] = file
  }

  return { inline, files, index }
}

/** Replace `<root>/` in every string, recursively, with a relative path. */
export function relativizePaths<T>(value: T, root: string): T {
  const prefix = root.endsWith(sep) ? root : root + sep
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.includes(prefix) ? v.split(prefix).join('') : v
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, inner] of Object.entries(v)) out[k] = walk(inner)
      return out
    }

    return v
  }

  return walk(value) as T
}

/** A tiny leading script telling the client where the per-component files are. */
export function bakedRpcUrlScript(base: string): string {
  return `<script>globalThis.__ATLAS_STATIC_RPC_URL__ = ${JSON.stringify(base + BAKED_RPC_DIR)}</script>`
}
