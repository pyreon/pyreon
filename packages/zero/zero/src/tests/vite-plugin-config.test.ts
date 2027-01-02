import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { defaultClientConditions, defaultServerConditions, resolveConfig } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'

// `zeroPlugin()` returns Plugin[] — `[mainPlugin]` for non-SSG modes,
// `[mainPlugin, ssgPlugin]` for `mode: "ssg"`. The first entry is always
// the main plugin and is what these tests inspect.
function getMainPlugin(plugins: any): any {
  return Array.isArray(plugins) ? plugins[0] : plugins
}

// Hoist the heavy import to module scope so the cold-transform cost
// (vite-plugin has ~200ms+ cold transform under CI parallel-load with
// 60+ concurrent vitest workers) is paid ONCE per test file, not per
// `it()` body. Pre-fix: every `it()` did `vitePluginModulePromise`
// — the first to run paid the full cost, occasionally tripping vitest's
// 20s default timeout and flaking the suite. This is the same pattern
// documented in [heavy-eager-import-ci-cold-timeout]: the import IS
// needed at runtime (these tests invoke `zeroPlugin()`), so the lazy-load
// recipe doesn't apply — but module-scope caching amortizes the cost
// across all tests in the file.
const vitePluginModulePromise = import('../vite-plugin')

describe('zero vite-plugin config', () => {
  it('exports zeroPlugin function', async () => {
    const mod = await vitePluginModulePromise
    expect(typeof mod.zeroPlugin).toBe('function')
  })

  it('returns a plugin with correct name', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugin = getMainPlugin(zeroPlugin())
    expect(plugin.name).toBe('pyreon-zero')
  })

  it("leaves the export conditions of the app alone: they are Vite's and `@pyreon/vite-plugin`'s", async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugins = [zeroPlugin({ mode: 'ssr' })]
    const { environments } = await resolveConfig({ configFile: false, logLevel: 'silent', plugins }, 'serve')
    expect(environments.client!.resolve.conditions).toEqual(defaultClientConditions)
    expect(environments.ssr!.resolve.conditions).toEqual(defaultServerConditions)
  })

  it('config() returns optimizeDeps.exclude array', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugin = getMainPlugin(zeroPlugin())
    const config = await plugin.config({ root: process.cwd() })
    expect(Array.isArray(config.optimizeDeps.exclude)).toBe(true)
  })

  it('returns empty exclude when no @pyreon/ dir in node_modules', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugin = getMainPlugin(zeroPlugin())
    // Nonexistent root — no @pyreon packages found
    const config = await plugin.config({ root: '/tmp/nonexistent-project' })
    expect(config.optimizeDeps.exclude).toEqual([])
  })

  it('finds the packages of the project when the root is a subfolder of it', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const project = mkdtempSync(join(tmpdir(), 'pyreon-zero-root-'))
    const installed = join(project, 'node_modules/@pyreon')
    mkdirSync(join(installed, 'runtime-server'), { recursive: true })
    const root = join(project, 'apps/site')
    // The app has packages of its own, one of them also further up.
    for (const name of ['charts', 'zero']) {
      mkdirSync(join(root, 'node_modules/@pyreon', name), { recursive: true })
    }
    const config = await getMainPlugin(zeroPlugin()).config({ root })
    rmSync(project, { recursive: true })
    expect(config.optimizeDeps.exclude.sort()).toEqual([
      '@pyreon/charts',
      '@pyreon/runtime-server',
      '@pyreon/zero',
    ])
  })

  // A package that zero keeps out of the optimizer brings its CommonJS to the browser as it is, unless `pyreon()` names that
  // library. So `pyreon()` has to find every package that zero finds, whatever the app's own package.json says.
  it.each([
    ['a package of the workspace has it', { dependencies: { '@acme/ui': '1.0.0' } }],
    ['it is a peer dependency', { peerDependencies: { '@pyreon/dnd': '1.0.0' } }],
  ])('names the CommonJS of an installed package: %s', async (_, manifest) => {
    const { zeroPlugin } = await vitePluginModulePromise
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-zero-commonjs-')))
    const put = (folder: string, content: object): void => {
      mkdirSync(join(project, folder), { recursive: true })
      writeFileSync(join(project, folder, 'package.json'), JSON.stringify(content))
    }
    for (const name of ['@pyreon/dnd', '@atlaskit/pragmatic-drag-and-drop', 'bind-event-listener']) put(`node_modules/${name}`, { name, version: '1.0.0' })
    put('apps/web', { name: 'web', ...manifest })
    const root = join(project, 'apps/web')
    const { optimizeDeps } = await resolveConfig({ root, configFile: false, plugins: [pyreon(), zeroPlugin()] }, 'serve')
    rmSync(project, { recursive: true })
    expect(optimizeDeps.exclude).toContain('@pyreon/dnd')
    expect(optimizeDeps.include).toContain('@pyreon/dnd > @atlaskit/pragmatic-drag-and-drop > bind-event-listener')
  })

  it('config() includes define for __ZERO_MODE__ and __ZERO_BASE__', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugin = getMainPlugin(zeroPlugin())
    const config = await plugin.config({ root: process.cwd() })
    expect(config.define.__ZERO_MODE__).toBeDefined()
    expect(config.define.__ZERO_BASE__).toBeDefined()
  })

  // Port handling — zero-canonical default is 3000 (matches `zero dev`,
  // adapter, and Next.js / Remix / Astro convention). Precedence:
  //   1. Vite CLI `--port N` (argv detection skips plugin default)
  //   2. User `vite.config.ts server: { port: N }` (user beats plugin)
  //   3. `zero({ port: N })` (resolved into config.port)
  //   4. Default 3000
  // The argv-detection layer is load-bearing: PR #579 proved that
  // returning `server.port: 3000` unconditionally clobbered `vite
  // --port 517N --strictPort` in the e2e webServer (memory: vite cli
  // port doesnt override plugin).
  describe('port defaults', () => {
    const originalArgv = process.argv
    afterEach(() => {
      process.argv = originalArgv
    })

    it('defaults to 3000 when no user port and no CLI flag', async () => {
      process.argv = ['/usr/bin/bun', 'vite']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server.port).toBe(3000)
    })

    it('honours zero({ port: N }) override', async () => {
      process.argv = ['/usr/bin/bun', 'vite']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin({ port: 4242 }))
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server.port).toBe(4242)
    })

    it('skips default when CLI passes --port (so CLI value wins)', async () => {
      process.argv = ['/usr/bin/bun', 'vite', '--port', '5173']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server).toBeUndefined()
    })

    it('skips default for --port=N form', async () => {
      process.argv = ['/usr/bin/bun', 'vite', '--port=5173']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server).toBeUndefined()
    })

    it('skips default for -p short flag', async () => {
      process.argv = ['/usr/bin/bun', 'vite', '-p', '5173']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server).toBeUndefined()
    })

    it('explicit zero({ port }) still applies even when CLI has --port', async () => {
      // If the user set port via zero({}), they want plugin to apply it
      // (Vite's merge still lets user vite.config.ts server.port and
      // CLI override on top — this assertion only locks the plugin's
      // OWN return, not the final merged config).
      process.argv = ['/usr/bin/bun', 'vite', '--port', '5173']
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin({ port: 4242 }))
      const config = await plugin.config({ root: process.cwd() })
      expect(config.server.port).toBe(4242)
    })
  })

  describe('argvHasPortFlag helper', () => {
    it('detects --port flag', async () => {
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '--port', '5173'])).toBe(true)
    })

    it('detects --port=N form', async () => {
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '--port=5173'])).toBe(true)
    })

    it('detects -p short flag', async () => {
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '-p', '5173'])).toBe(true)
    })

    it('detects -p=N form', async () => {
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '-p=5173'])).toBe(true)
    })

    it('returns false when no port flag present', async () => {
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '--mode', 'development'])).toBe(false)
    })

    it('does not match unrelated flags containing "port"', async () => {
      // Defensive: ensure we don't accidentally match `--portfolio`
      // or similar long-form flags that happen to share a prefix.
      const { argvHasPortFlag } = await vitePluginModulePromise
      expect(argvHasPortFlag(['node', 'vite', '--portfolio'])).toBe(false)
    })
  })

  // Precedence: zero({ base }) > Vite's base (CLI flag, inline build({ base }),
  // vite.config.base) > '/'. A plugin's config() return is merged OVER the
  // user config, so returning the default '/' swallowed every Vite-level base
  // (#4269: `vite build --base /x/` on an SSG app; #4391: loom's programmatic
  // build({ base })). The plugin returns a base only when zero was given one.
  describe('base precedence', () => {
    it('returns NO base when zero({ base }) is unset (Vite default / CLI / vite.config stand)', async () => {
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const config = await plugin.config({ root: process.cwd(), base: '/from-vite/' })
      expect(config.base).toBeUndefined()
    })

    it('honours zero({ base: "/sub/" })', async () => {
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin({ base: '/sub/' }))
      const config = await plugin.config({ root: process.cwd() })
      expect(config.base).toBe('/sub/')
    })

    it('an explicit zero({ base }) wins over a Vite-level base', async () => {
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin({ base: '/zero/' }))
      const config = await plugin.config({ root: process.cwd(), base: '/cli/' })
      expect(config.base).toBe('/zero/')
    })
  })

  describe('configResolved syncs __ZERO_BASE__ to final resolved base', () => {
    it('overwrites define.__ZERO_BASE__ with resolvedConfig.base', async () => {
      // configResolved fires AFTER Vite has merged plugin returns with
      // user config + CLI overrides. The resolved base is what Vite
      // actually applies; the define must reflect it so startClient's
      // router base matches the served asset prefix. Without this sync
      // a `vite --base=/sub/` build would emit assets at /sub/* but
      // bake __ZERO_BASE__ = '/', producing broken Link hrefs.
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin())
      const resolved = {
        root: process.cwd(),
        base: '/cli-applied/',
        define: { __ZERO_BASE__: JSON.stringify('/') },
      }
      plugin.configResolved(resolved)
      expect(resolved.define.__ZERO_BASE__).toBe(JSON.stringify('/cli-applied/'))
    })

    it('rewrites __ZERO_SERVER_CONFIG__ so the production server routes under the resolved base', async () => {
      // The server strips/prefixes with the base from this define. Before the
      // sync it kept zero's default '/' while Vite emitted assets under the
      // CLI base, so the server routed `/sub/about` as an unknown page.
      const { zeroPlugin } = await vitePluginModulePromise
      const plugin = getMainPlugin(zeroPlugin({ mode: 'ssr' }))
      const config = await plugin.config({ root: process.cwd() }, { command: 'build', mode: 'production' })
      const resolved = {
        root: process.cwd(),
        base: '/sub/',
        command: 'build',
        define: { ...config.define },
      }
      plugin.configResolved(resolved)
      expect(JSON.parse(resolved.define.__ZERO_SERVER_CONFIG__).base).toBe('/sub/')
    })
  })

  // Each render mode auto-wires its build-time companion plugin:
  //   - `ssg` → ssgPlugin (prerender every path to dist/<path>/index.html)
  //   - `ssr` / `isr` → ssrPlugin (bundle the SSR handler into
  //     dist/server/entry-server.js + dispatch adapter.build)
  //   - `spa` → no companion (SPA ships a client bundle only)
  //
  // These tests target the MODE→COMPANION wiring specifically; the orthogonal
  // image/font auto-wire (default-on) is covered exhaustively by
  // `zero-auto-wire-plugins.test.ts`. We pass `image: false, font: false`
  // here to keep the chain mode-focused — otherwise every length+order
  // assertion below would have to account for two extra plugins.
  describe('mode → companion plugin wiring', () => {
    it('mode: "spa" returns a single-plugin array (no companion needed)', async () => {
      const { zeroPlugin } = await vitePluginModulePromise
      const plugins = zeroPlugin({ mode: 'spa', image: false, font: false, favicon: false }) as any
      expect(Array.isArray(plugins)).toBe(true)
      // + the always-on build-summary plugin (after every step that writes;
      // opt-out via buildSummary: false), and the one that runs these steps
      // in watch mode, always LAST.
      // + `pyreon-zero-app-settings` (what the app's Vite config says, for the
      // server's own build), always 2nd, and `pyreon-zero:client-flags`
      // (build-time client defines), always 3rd.
      expect(plugins.map((p: { name: string }) => p.name)).toEqual(['pyreon-zero', 'pyreon-zero-app-settings', 'pyreon-zero:client-flags', 'pyreon-zero:route-server-exports', 'pyreon-zero-unheard-errors', 'pyreon-zero-host-headers', 'pyreon-zero-build-summary', 'pyreon-zero-last-steps'])
    })

    it('mode: "ssg" returns main plugin AND ssg plugin AND the preview of a static build', async () => {
      const { zeroPlugin } = await vitePluginModulePromise
      const plugins = zeroPlugin({ mode: 'ssg', image: false, font: false, favicon: false }) as any
      expect(Array.isArray(plugins)).toBe(true)
      // + `pyreon-zero:client-flags` (build-time client defines), always 3rd.
      expect(plugins.map((p: { name: string }) => p.name)).toEqual(['pyreon-zero', 'pyreon-zero-app-settings', 'pyreon-zero:client-flags', 'pyreon-zero:route-server-exports', 'pyreon-zero-unheard-errors', 'pyreon-zero-ssg', 'pyreon-zero-static-preview', 'pyreon-zero-host-headers', 'pyreon-zero-build-summary', 'pyreon-zero-last-steps'])
    })

    it('mode: "ssr" returns main plugin AND ssr plugin', async () => {
      // ssrPlugin auto-wires the SSR bundle build that produces
      // `dist/server/entry-server.js`. Without it, `mode: "ssr"` was
      // types-only — `Adapter.build({ kind: 'ssr' })` was implemented
      // for all 6 adapters but never invoked.
      const { zeroPlugin } = await vitePluginModulePromise
      const plugins = zeroPlugin({ mode: 'ssr', image: false, font: false, favicon: false }) as any
      expect(Array.isArray(plugins)).toBe(true)
      // Phase 2 — hybrid rendering: ssgPlugin ALSO joins server-mode builds
      // to prerender renderMode='ssg' routes. ORDER IS LOAD-BEARING: ssg
      // runs before ssr so prerendered files exist when adapter staging
      // copies the client dir.
      // + `pyreon-zero:client-flags` (build-time client defines), always 3rd.
      expect(plugins.map((p: { name: string }) => p.name)).toEqual(['pyreon-zero', 'pyreon-zero-app-settings', 'pyreon-zero:client-flags', 'pyreon-zero:route-server-exports', 'pyreon-zero-unheard-errors', 'pyreon-zero-ssg', 'pyreon-zero-ssr', 'pyreon-zero-host-headers', 'pyreon-zero-build-summary', 'pyreon-zero-last-steps'])
    })

    it('mode: "isr" returns main plugin AND ssr plugin (same plugin handles both)', async () => {
      // ISR shares the SSR plugin — `createServer` dispatches mode at
      // runtime via `wireRenderMode`. Same bundle, different runtime
      // wrapper.
      const { zeroPlugin } = await vitePluginModulePromise
      const plugins = zeroPlugin({ mode: 'isr', image: false, font: false, favicon: false }) as any
      expect(Array.isArray(plugins)).toBe(true)
      // + `pyreon-zero:client-flags` (build-time client defines), always 3rd.
      expect(plugins.map((p: { name: string }) => p.name)).toEqual(['pyreon-zero', 'pyreon-zero-app-settings', 'pyreon-zero:client-flags', 'pyreon-zero:route-server-exports', 'pyreon-zero-unheard-errors', 'pyreon-zero-ssg', 'pyreon-zero-ssr', 'pyreon-zero-host-headers', 'pyreon-zero-build-summary', 'pyreon-zero-last-steps'])
    })

    it('default mode (no config) is "ssr" → returns main plugin AND ssr plugin', async () => {
      // Defaults from `resolveConfig`: `mode: "ssr"`. So the default
      // chain includes the SSR companion.
      const { zeroPlugin } = await vitePluginModulePromise
      const plugins = zeroPlugin({ image: false, font: false, favicon: false }) as any
      expect(Array.isArray(plugins)).toBe(true)
      // + `pyreon-zero:client-flags` (build-time client defines), always 3rd.
      expect(plugins.map((p: { name: string }) => p.name)).toEqual(['pyreon-zero', 'pyreon-zero-app-settings', 'pyreon-zero:client-flags', 'pyreon-zero:route-server-exports', 'pyreon-zero-unheard-errors', 'pyreon-zero-ssg', 'pyreon-zero-ssr', 'pyreon-zero-host-headers', 'pyreon-zero-build-summary', 'pyreon-zero-last-steps'])
    })
  })
})

describe('zero vite-plugin — server config define', () => {
  // The generated server entry cannot import vite.config.ts; this define is
  // how `mode: 'isr'`, `base`, … reach `createServer` in production.
  it('injects the serializable config as __ZERO_SERVER_CONFIG__', async () => {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugins = zeroPlugin({ mode: 'isr', base: '/app/', isr: { revalidate: 30 } })
    const plugin = getMainPlugin(plugins)
    const config = await plugin.config({ root: process.cwd() }, { command: 'build', mode: 'production' })
    const injected = JSON.parse(config.define.__ZERO_SERVER_CONFIG__)
    expect(injected).toMatchObject({ mode: 'isr', base: '/app/', isr: { revalidate: 30 } })
  })
})
