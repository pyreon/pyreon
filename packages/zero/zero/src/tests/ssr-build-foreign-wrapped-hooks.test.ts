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
import * as vite from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  buildSsrBundle,
  isForeignViteEnvironment,
  materializeEntry,
  pickUserPlugins,
  withFreshHookObjects,
} from '../ssr-build-shared'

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

  it('leaves a non-hook property with a handler key untouched', () => {
    const api = { handler: () => 'api' }
    const onlyApi = { name: 'api-only', api } as unknown as Plugin
    expect(withFreshHookObjects(onlyApi)).toBe(onlyApi)

    const transform = { handler: (): null => null }
    wrapAsForeignVite(transform)
    const withHook = { name: 'api-and-hook', api, transform } as unknown as Plugin
    const copy = withFreshHookObjects(withHook) as unknown as { api: unknown; transform: unknown }
    expect(copy.transform).not.toBe(transform)
    expect(copy.api).toBe(api)
  })
})

describe('pickUserPlugins copies hook objects only for a foreign Vite', () => {
  it('keeps every plugin object when the outer build ran on the same Vite', () => {
    const transform = { filter: { id: /x/ }, handler: (): null => null }
    const plugin = { name: 'same-vite', transform } as unknown as Plugin
    const picked = pickUserPlugins([plugin], new Set([plugin]), false)
    expect(picked[0]).toBe(plugin)
    expect((picked[0] as unknown as { transform: unknown }).transform).toBe(transform)
  })

  it('copies the hook objects when the outer build ran on another Vite copy', () => {
    const transform = { handler: (): null => null }
    wrapAsForeignVite(transform)
    const plugin = { name: 'foreign-vite', transform } as unknown as Plugin
    const picked = pickUserPlugins([plugin], new Set([plugin]), true)
    expect(picked[0]).not.toBe(plugin)
  })

  it('tells environments of this Vite copy from any other object', () => {
    // Another Vite copy's environment is an instance of THAT copy's class.
    class ForeignBuildEnvironment {}
    expect(isForeignViteEnvironment(new ForeignBuildEnvironment(), vite)).toBe(true)
    expect(isForeignViteEnvironment(undefined, vite)).toBe(true)
    const own = Object.create(vite.BuildEnvironment.prototype) as unknown
    expect(isForeignViteEnvironment(own, vite)).toBe(false)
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
      outerPlugins: {
        resolved: [probeA, probeB],
        declared: [probeA, probeB],
        // The other copy's environment: not an instance of this Vite's classes.
        environment: { name: 'client' },
      },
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

/**
 * With ONE Vite the forwarded plugin must reach the sub-build as the same
 * object. A real outer `build()` wraps the hook (the accessor shape above, from
 * this same Vite) and launches the sub-build from `closeBundle` with its own
 * `this.environment`, as the SSR / SSG plugins do.
 */
describe('with one Vite the SSR sub-build forwards the plugin itself', () => {
  const INNER_FLAG = '__ZERO_TEST_SAME_VITE_FORWARD__'
  let root: string
  const innerTransformed: string[] = []
  const outerTransformed: string[] = []
  let foundSelfInInner: boolean | undefined

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'zero-same-vite-forward-'))
    const outerEntry = join(root, 'outer-entry.js')
    await materializeEntry(outerEntry, 'export default 1\n')
    const innerEntry = join(root, '.zero-entry.js')
    await materializeEntry(innerEntry, `export default ${JSON.stringify(MARKER)}\n`)

    // A filter the build-specific `configResolved` below replaces.
    const transform: { handler: (code: string, id: string) => null; filter: unknown } = {
      filter: { id: /entry\.js$/ },
      handler(_code, id) {
        ;(process.env[INNER_FLAG] === '1' ? innerTransformed : outerTransformed).push(id)
        return null
      },
    }
    const probe: Plugin = {
      name: 'user-late-filter',
      configResolved(config) {
        if (process.env[INNER_FLAG] !== '1') return
        // A plugin that finds itself by identity in the resolved chain.
        foundSelfInInner = config.plugins.includes(probe)
        // A filter assigned late, on the ORIGINAL hook object: Vite's
        // accessor carries it to the wrapped copy the sub-build runs.
        transform.filter = { id: /^\0never-matches$/ }
      },
      transform: transform as unknown as Plugin['transform'],
    }

    let resolvedPlugins: readonly Plugin[] = []
    const launcher: Plugin = {
      name: 'test-launch-sub-build',
      configResolved(config) {
        resolvedPlugins = config.plugins
      },
      async closeBundle() {
        await buildSsrBundle({
          root,
          entryPath: innerEntry,
          outDir: join(root, 'inner-out'),
          outputFilename: 'entry-server.js',
          envFlag: INNER_FLAG,
          userConfig: {},
          outerPlugins: { resolved: resolvedPlugins, declared: [probe], environment: this.environment },
        })
      },
    }

    await vite.build({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [probe, launcher],
      build: { outDir: join(root, 'outer-out'), rollupOptions: { input: outerEntry } },
    })
  }, 120_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('the outer build ran the hook', () => {
    expect(outerTransformed.some((id) => id.endsWith('outer-entry.js'))).toBe(true)
  })

  it('keeps the plugin identity in the sub-build', () => {
    expect(foundSelfInInner).toBe(true)
  })

  it('a filter assigned in the sub-build\'s configResolved reaches the hook it runs', () => {
    expect(innerTransformed).toEqual([])
  })
})
