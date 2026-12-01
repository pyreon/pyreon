/**
 * #4926: a forwarded plugin whose hook objects another Vite copy already
 * wrapped must not crash the SSR sub-build.
 *
 * When an app resolves a different Vite than `@pyreon/zero` does, the client
 * build runs on the app's copy and the SSR sub-build on zero's. Vite's
 * `wrapHookObject` redefines an object-form hook's `filter` and `order` as
 * accessors (non-configurable when the hook did not declare the key) and
 * remembers the hook in a MODULE-LEVEL WeakMap, so the second copy redefined
 * them again and threw `Cannot redefine property: filter` (or `order`).
 *
 * Installing two Vite copies is not possible inside a unit test, so the hook
 * is pre-wrapped here exactly as the other copy leaves it (same accessor
 * shape as vite's `wrapHookObject`), and the REAL `buildSsrBundle` runs on
 * the workspace's Vite.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildSsrBundle, materializeEntry, withFreshHookObjects } from '../ssr-build-shared'

const ENV_FLAG = '__ZERO_TEST_FOREIGN_WRAPPED_HOOKS__'
const MARKER = '__probe_marker__'

/** What another Vite copy's `wrapHookObject` does to the ORIGINAL hook object. */
function wrapAsForeignVite(hook: { filter?: unknown; order?: unknown }): void {
  const wrapped = [{ ...hook }]
  Object.defineProperty(hook, 'filter', {
    get: () => wrapped[0]!.filter,
    set: (v: unknown) => {
      for (const h of wrapped) h.filter = v
    },
  })
  Object.defineProperty(hook, 'order', {
    get: () => wrapped[0]!.order,
    set: (v: unknown) => {
      for (const h of wrapped) h.order = v
    },
  })
}

describe('withFreshHookObjects', () => {
  it('keeps a plugin without object-form hooks as is', () => {
    const plugin: Plugin = { name: 'plain', transform: () => null }
    expect(withFreshHookObjects(plugin)).toBe(plugin)
  })

  it('copies object-form hooks with the filter and order read through the accessors', () => {
    const handler = (): null => null
    const transform = { filter: { id: /x/ }, order: 'pre' as const, handler }
    const plugin = { name: 'p', transform, api: { tag: 1 } } as unknown as Plugin
    wrapAsForeignVite(transform)
    const copy = withFreshHookObjects(plugin) as unknown as {
      transform: Record<string, unknown>
      api: unknown
      name: string
    }
    expect(copy).not.toBe(plugin)
    expect(copy.transform).not.toBe(transform)
    expect(copy.transform).toEqual({ filter: { id: /x/ }, order: 'pre', handler })
    // Plain configurable data properties: the inner Vite's own wrap can
    // redefine them.
    for (const key of ['filter', 'order']) {
      const d = Object.getOwnPropertyDescriptor(copy.transform, key)
      expect(d?.configurable, key).toBe(true)
      expect('value' in (d ?? {}), key).toBe(true)
    }
    expect(copy.api).toBe((plugin as unknown as { api: unknown }).api)
    expect(copy.name).toBe('p')
  })
})

describe('the SSR sub-build forwards a plugin another Vite copy wrapped (#4926)', () => {
  let root: string
  let outDir: string
  const seen: string[] = []

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'zero-foreign-wrapped-hooks-'))
    outDir = join(root, 'out')
    const entryPath = join(root, '.zero-entry.js')
    await materializeEntry(entryPath, `export default ${JSON.stringify(MARKER)}\n`)

    // No `filter` declared: the foreign wrap leaves a non-configurable
    // `filter` accessor — the exact `Cannot redefine property: filter` shape.
    const unfiltered = {
      order: 'pre' as const,
      handler(code: string) {
        return code.replace(MARKER, '__probe_transformed__')
      },
    }
    // No `order` declared (non-configurable `order`), and a filter the inner
    // build must still apply.
    const filtered = {
      filter: { id: /\.zero-entry/ },
      handler(code: string, id: string) {
        seen.push(id)
        return code
      },
    }
    const probeA = { name: 'user-probe-a', transform: unfiltered } as unknown as Plugin
    const probeB = { name: 'user-probe-b', transform: filtered } as unknown as Plugin
    wrapAsForeignVite(unfiltered)
    wrapAsForeignVite(filtered)

    await buildSsrBundle({
      root,
      entryPath,
      outDir,
      outputFilename: 'entry-server.js',
      envFlag: ENV_FLAG,
      userConfig: {},
      outerPlugins: { resolved: [probeA, probeB], declared: [probeA, probeB] },
    })
  }, 120_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('builds, and the forwarded hooks ran, with the declared filter applied', () => {
    const out = readFileSync(join(outDir, 'entry-server.js'), 'utf8')
    expect(out).toContain('__probe_transformed__')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((id) => id.includes('.zero-entry'))).toBe(true)
  })
})
