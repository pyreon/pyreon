/**
 * #4892: the inner SSR sub-build forwards the USER's plugins, never Vite's.
 *
 * The SSR and SSG plugins captured `resolved.plugins` in `configResolved` and
 * handed it to `buildSsrBundle` as "the user plugins". That list is the whole
 * resolved chain — `vite:css`, `builtin:vite-resolve`, `native:manifest-*`, …
 * — so the inner `build()` ran every internal plugin twice (its own chain
 * plus the forwarded copy). Under vite 8.4 the manifest pair always runs: the
 * first `native:manifest-compatible` deletes the manifest asset (the
 * sub-build has `build.manifest` off) and the second reads `.type` on
 * `undefined`, so every `zero build` in ssr/isr/ssg mode crashed with
 * `[plugin native:manifest-compatible] TypeError: Cannot read properties of
 * undefined (reading 'type')`.
 *
 * The outer chains here come from Vite's REAL `resolveConfig`, so they carry
 * the real internal plugins; only `build` is stubbed, to capture the inner
 * config. The call-site tests drive the shipped `ssrPlugin` / `ssgPlugin`
 * hooks through that same `resolveConfig`, so the capture they do is the one
 * that ships.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { InlineConfig, Plugin, PluginOption } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { endBuild } from './end-build'

/** Configs handed to vite's `build` during the test. */
const captured: InlineConfig[] = []

vi.mock('vite', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    build: async (config: InlineConfig) => {
      captured.push(config)
      return undefined
    },
  }
})

const ENV_FLAG = '__ZERO_TEST_FORWARD_USER_PLUGINS__'
let root: string

beforeEach(() => {
  captured.length = 0
  root = mkdtempSync(join(tmpdir(), 'zero-forward-user-plugins-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  delete process.env[ENV_FLAG]
  vi.restoreAllMocks()
})

async function resolveOuter(
  plugins: PluginOption[],
  extra: InlineConfig = {},
): Promise<readonly Plugin[]> {
  const { resolveConfig } = await import('vite')
  const resolved = await resolveConfig(
    { ...extra, root, configFile: false, logLevel: 'silent', plugins },
    'build',
    'production',
  )

  return resolved.plugins
}

/** The inner config's plugins that came from the OUTER chain. */
function forwardedFrom(config: InlineConfig, outer: readonly Plugin[]): Plugin[] {
  const inner = (config.plugins ?? []).flat(3) as Plugin[]
  return inner.filter((p) => outer.includes(p))
}

async function runFunnel(
  resolved: readonly Plugin[],
  declared: PluginOption,
): Promise<InlineConfig> {
  const { buildSsrBundle, materializeEntry } = await import('../ssr-build-shared')
  const entryPath = join(root, '.zero-entry.js')
  await materializeEntry(entryPath, 'export default {}\n')
  await buildSsrBundle({
    root,
    entryPath,
    outDir: join(root, 'out'),
    outputFilename: 'entry-server.js',
    envFlag: ENV_FLAG,
    userConfig: {},
    outerPlugins: { resolved, declared },
  })
  const config = captured[0]
  expect(config, 'vite build was never called').toBeDefined()

  return config!
}

describe('buildSsrBundle forwards only the user plugins of the outer chain (#4892)', () => {
  it('the real resolved chain carries Vite internals — the premise of the bug', async () => {
    const outer = await resolveOuter([{ name: 'user-probe' }])
    const names = outer.map((p) => p.name)
    expect(names).toContain('user-probe')
    expect(names.some((n) => n.startsWith('vite:'))).toBe(true)
    expect(names.length).toBeGreaterThan(5)
  })

  it('forwards the user plugin and none of the internal plugins', async () => {
    const probe: Plugin = { name: 'user-probe' }
    const outer = await resolveOuter([probe])
    const config = await runFunnel(outer, [probe])
    expect(forwardedFrom(config, outer)).toEqual([probe])
  })

  it('reads nested arrays and promises in the declared option, as Vite does', async () => {
    const a: Plugin = { name: 'user-a' }
    const b: Plugin = { name: 'user-b' }
    const declared: PluginOption = [[a], Promise.resolve(b), false, null]
    const outer = await resolveOuter([[a], Promise.resolve(b)])
    const config = await runFunnel(outer, declared)
    expect(forwardedFrom(config, outer).map((p) => p.name)).toEqual(['user-a', 'user-b'])
  })

  it('does not forward a user plugin Vite dropped from the build chain', async () => {
    const serveOnly: Plugin = { name: 'user-serve-only', apply: 'serve' }
    const outer = await resolveOuter([serveOnly])
    const config = await runFunnel(outer, [serveOnly])
    const inner = (config.plugins ?? []).flat(3) as Plugin[]
    expect(inner).not.toContain(serveOnly)
  })

  it('forwards nothing when no outer plugins are given', async () => {
    const config = await runFunnel([], undefined)
    const inner = (config.plugins ?? []).flat(3) as Plugin[]
    expect(inner.map((p) => p.name)).not.toContain('user-probe')
  })
})

describe('the shipped SSR / SSG plugins hand the funnel the right lists (#4892)', () => {
  function scaffold(): void {
    mkdirSync(join(root, 'dist'), { recursive: true })
    writeFileSync(join(root, 'dist', 'index.html'), '<html><body><!--pyreon-app--></body></html>')
    mkdirSync(join(root, 'src', 'routes'), { recursive: true })
    writeFileSync(join(root, 'src', 'routes', 'index.tsx'), 'export default () => null\n')
    writeFileSync(join(root, 'src', 'entry-server.ts'), 'export default {}\n')
  }

  async function driveCloseBundle(
    plugin: Plugin,
    probe: Plugin,
    extra: InlineConfig = {},
  ): Promise<readonly Plugin[]> {
    scaffold()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { appSettingsPlugin } = await import('../app-settings')
    // Vite runs the real `config` + `configResolved` hooks of the plugins here, which `zero()` puts together.
    const outer = await resolveOuter([appSettingsPlugin(), plugin, probe], extra)
    // Past the stubbed sub-build there is no server bundle to stage or
    // render, so the post-step may throw; the captured config is what counts.
    await endBuild(plugin as unknown as Parameters<typeof endBuild>[0]).catch(() => {})

    return outer
  }

  it('ssrPlugin', async () => {
    const { ssrPlugin } = await import('../ssr-plugin')
    const probe: Plugin = { name: 'user-probe' }
    const outer = await driveCloseBundle(ssrPlugin({ mode: 'ssr' }) as Plugin, probe)
    const config = captured.at(-1)
    expect(config, 'the SSR post-step never reached the sub-build').toBeDefined()
    expect(forwardedFrom(config!, outer)).toEqual([probe])
  })

  it('ssgPlugin', async () => {
    const { ssgPlugin } = await import('../ssg-plugin')
    const probe: Plugin = { name: 'user-probe' }
    const outer = await driveCloseBundle(ssgPlugin({ mode: 'ssg' }) as Plugin, probe)
    const config = captured[0]
    expect(config, 'the SSG post-step never reached the sub-build').toBeDefined()
    expect(forwardedFrom(config!, outer)).toEqual([probe])
  })

  // The sub-build must process CSS exactly as the client build did, or a
  // `?url` stylesheet hashes differently and the rendered HTML links a file
  // that was never written. See `ssr-build-css-url-matches-client.test.ts`.
  const CSS_USER_CONFIG: InlineConfig = {
    build: { cssTarget: 'chrome100', cssMinify: 'esbuild' },
    css: { devSourcemap: true },
  }

  it('ssrPlugin hands over the client CSS settings', async () => {
    const { ssrPlugin } = await import('../ssr-plugin')
    await driveCloseBundle(
      ssrPlugin({ mode: 'ssr' }) as Plugin,
      { name: 'user-probe' },
      CSS_USER_CONFIG,
    )
    const config = captured.at(-1)
    expect(config, 'the SSR post-step never reached the sub-build').toBeDefined()
    expect(config!.build).toMatchObject({ cssTarget: 'chrome100', cssMinify: 'esbuild' })
    expect(config!.css).toEqual({ devSourcemap: true })
  })

  it('ssgPlugin hands over the client CSS settings', async () => {
    const { ssgPlugin } = await import('../ssg-plugin')
    await driveCloseBundle(
      ssgPlugin({ mode: 'ssg' }) as Plugin,
      { name: 'user-probe' },
      CSS_USER_CONFIG,
    )
    const config = captured[0]
    expect(config, 'the SSG post-step never reached the sub-build').toBeDefined()
    expect(config!.build).toMatchObject({ cssTarget: 'chrome100', cssMinify: 'esbuild' })
    expect(config!.css).toEqual({ devSourcemap: true })
  })
})
