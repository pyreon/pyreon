/**
 * Which builds are told that the app has no users (`globalThis.__PYREON_USERS__`,
 * `users-flag.ts`), and real builds of an app without `@pyreon/zero`: one that
 * signs nobody out, one that does it from a lazy chunk, and a library that an
 * app of either kind uses. Which sources count is in `users-flag.test.ts`.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { _NO_USERS } from '@pyreon/reactivity/internal'
import { build, createLogger, type InlineConfig, type Plugin, resolveConfig } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import pyreon, { type PyreonPluginApi, type PyreonPluginOptions } from '../index'

const PACKAGE = resolve(import.meta.dirname, '../..')
const WORKSPACE = resolve(PACKAGE, '../..')
const NAME = 'globalThis.__PYREON_USERS__'
/** The key of the registry, in every build that can clear anything. */
const REGISTRY = 'pyreon/reset'

const dirs: string[] = []

// A build takes it from here, and an app is built for production.
beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'))

afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const INSTALLED = { core: 'core/core', reactivity: 'core/reactivity', 'runtime-dom': 'core/runtime-dom', 'react-compat': 'tools/react-compat', auth: 'fundamentals/auth' }

const FILES = {
  'package.json': '{ "dependencies": { "@pyreon/core": "*", "@pyreon/runtime-dom": "*" } }',
  'index.html': '<div id="app"></div><script type="module" src="/src/main.tsx"></script>',
  'src/main.tsx':
    "import { signal } from '@pyreon/reactivity'\nimport { mount } from '@pyreon/runtime-dom'\nconst n = signal(0)\n" +
    "mount(<button onClick={() => n.update((x) => x + 1)}>{() => n()}</button>, document.getElementById('app')!)\n",
}

/** A project with Pyreon installed. */
function project(files: Record<string, string> = {}): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-users-flag-')))
  dirs.push(root)
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  for (const [name, dir] of Object.entries(INSTALLED)) symlinkSync(join(WORKSPACE, dir), join(root, 'node_modules/@pyreon', name), 'dir')
  for (const [file, source] of Object.entries({ ...FILES, ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }

  return root
}

interface App {
  files?: Record<string, string>
  options?: PyreonPluginOptions
  vite?: InlineConfig
  /** Plugins the config lists before pyreon(). */
  before?: Plugin[]
}

const config = (root: string, options: PyreonPluginOptions = {}, vite: InlineConfig = {}, before: Plugin[] = []): InlineConfig => ({
  configFile: false,
  logLevel: 'silent',
  cacheDir: join(root, 'node_modules/.vite'),
  ...vite,
  root,
  plugins: [before, pyreon(options), vite.plugins],
})

/** The code of every file a build has written to `dir`. */
const written = (dir: string): string =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.m?js$/.test(file))
    .map((file) => readFileSync(join(dir, file), 'utf8'))
    .join('\n')

async function app({ files, options, vite, before }: App): Promise<string> {
  const root = project(files)
  await build(config(root, options, vite, before))

  return written(join(root, 'dist'))
}

const SIGN_OUT = "import { resetScope } from '@pyreon/reactivity'\nexport const signOut = () => resetScope('user')\n"

/** A script that runs beside the app: nobody can tell what it loads. */
const LOADS = "const { serve } = await import(process.argv[2] + '/test/serve.mjs')\nvoid serve\n"

/** A module that is in no file: only the finished build knows what it does. */
const generated: Plugin = {
  name: 'generated',
  resolveId: (id) => (id === 'virtual:sign-out' ? '\0sign-out' : null),
  load: (id) => (id === '\0sign-out' ? SIGN_OUT : null),
}

/**
 * Moves the code into the page and deletes its file, as `vite-plugin-singlefile`
 * does; or, with `into`, into a file of its own, because the page is not there yet.
 */
function singleFile({ enforce, order, into, keep, encode }: { enforce: 'pre' | 'post'; order?: 'pre'; into?: string; keep?: boolean; encode?: boolean }): Plugin {
  return {
    name: 'single-file',
    enforce,
    generateBundle: {
      order: order ?? null,
      handler(_options, bundle) {
        let code = ''
        for (const [name, file] of Object.entries(bundle)) {
          if (file.type !== 'chunk') continue
          code += file.code
          if (!keep) delete bundle[name]
        }
        const script = encode ? `<script type="module" src="data:text/javascript;base64,${btoa(encodeURIComponent(code))}"></script>` : `<script type="module">${code}</script>`
        const page = bundle['index.html']
        if (into) this.emitFile({ type: 'asset', fileName: into, source: into.endsWith('.html') ? script : code })
        else if (page?.type === 'asset') page.source = `${String(page.source)}${script}`
        else this.error('no page')
      },
    },
  }
}

const calls = (from: string): string => `import { signOut } from '${from}'\nvoid signOut()\n`

/** Apps that sign out through something no look into the sources finds. */
const HIDDEN: Record<string, () => App> = {
  'a virtual module': () => GENERATED,
  'a file only a plugin can read': () => ({
    files: { 'src/account.widget': `<template></template>\n${SIGN_OUT}`, 'src/main.tsx': calls('./account.widget') },
    vite: { plugins: [{ name: 'widget', transform: (code, id) => (id.endsWith('.widget') ? { code: code.replace(/^<.*>\n/, ''), moduleType: 'js', map: null } : null) }] },
  }),
  'a file outside the project': () => {
    const outside = mkdtempSync(join(PACKAGE, '.users-flag-'))
    dirs.push(outside)
    writeFileSync(join(outside, 'session.ts'), SIGN_OUT)

    return { files: { 'src/main.tsx': calls('shared/session') }, vite: { resolve: { alias: { shared: outside } } } }
  },
  'a dependency that does not list it': () => ({
    files: {
      'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "our-auth": "*" } }',
      'node_modules/our-auth/package.json': '{ "name": "our-auth", "type": "module", "main": "index.js" }',
      'node_modules/our-auth/index.js': SIGN_OUT,
      'src/main.tsx': calls('our-auth'),
    },
  }),
}

const GENERATED: App = { files: { 'src/main.tsx': "import { signOut } from 'virtual:sign-out'\nvoid signOut()\n" }, vite: { plugins: [generated] } }

describe('the flag', () => {
  /** What the browser build of an app without a sign-out is told. */
  async function told(vite: InlineConfig = {}, options?: PyreonPluginOptions, command: 'build' | 'serve' = 'build', files?: Record<string, string>) {
    const { environments } = await resolveConfig(config(project(files), options, vite), command)

    return environments.client?.define?.[NAME]
  }

  it('is off for an app that signs nobody out, and on with `users: true`', async () => {
    expect(await told()).toBe('false')
    expect(await told({}, { users: true })).toBe('true')
    expect(await told({}, {}, 'build', { 'src/session.ts': SIGN_OUT })).toBe('true')
  })

  it.each<[string, InlineConfig, 'build' | 'serve']>([
    ['the dev server and a test', {}, 'serve'],
    ['a library', { build: { lib: { entry: 'src/main.tsx', formats: ['es'] } } }, 'build'],
    ['Storybook', { plugins: [{ name: 'storybook:code-generator-plugin' }] }, 'build'],
    ['a build that keeps watching', { build: { watch: {} } }, 'build'],
    ['a server build', { build: { ssr: 'src/main.tsx' } }, 'build'],
  ])('leaves the name to %s', async (_name, vite, command) => {
    expect(await told(vite, {}, command)).toBeUndefined()
  })

  it('is on when the build leaves a module to the browser', async () => {
    expect(await told({ build: { rolldownOptions: { external: ['our-widget'] } } })).toBe('true')
    expect(await told({ define: { [NAME]: 'false' }, build: { rolldownOptions: { external: ['our-widget'] } } })).toBe('true')
  })

  it.each<[string, string, Plugin & { _options?: object }]>([
    ['on', 'shares a package of Pyreon', { name: 'module-federation-vite', _options: { shared: { '@pyreon/reactivity': { singleton: true } } } }],
    ['on', 'shares one under another name', { name: 'module-federation-vite', _options: { shared: { signals: { shareConfig: { import: '@pyreon/reactivity' } } } } }],
    ['on', 'does not say what it shares', { name: 'originjs:federation' }],
    ['off', 'shares something else', { name: 'module-federation-vite', _options: { shared: { 'date-fns': {} } } }],
    ['off', 'shares nothing', { name: 'module-federation-vite', _options: { shared: {} } }],
  ])('is %s with a module federation that %s', async (state, _what, plugin) => {
    // The plugin is several, and one of them has the options.
    expect(await told({ plugins: [{ name: 'vite:module-federation-config' }, plugin] })).toBe(state === 'on' ? 'true' : 'false')
  })

  it('is what the config says when it defines the name', async () => {
    expect(await told({ define: { [NAME]: 'true' } })).toBe('true')
    expect(await told({ define: { [NAME]: false } }, {}, 'build', { 'src/session.ts': SIGN_OUT })).toBe('false')
    expect(await told({ define: { [NAME]: 'false' } }, { users: true })).toBe('true')
  })

  it('is what the app says with `users`, whatever else speaks for the other answer', async () => {
    const loads = { 'scripts/shoot.mjs': LOADS }
    const federation: Plugin = { name: 'originjs:federation' }
    const says = (vite: InlineConfig, files?: Record<string, string>) => Promise.all([false, true].map((users) => told(vite, { users }, 'build', files)))
    expect(await says({}, loads)).toEqual(['false', 'true'])
    expect(await says({}, { 'src/session.ts': SIGN_OUT })).toEqual(['false', 'true'])
    expect(await says({ define: { [NAME]: 'true' } })).toEqual(['false', 'true'])
    expect(await says({ plugins: [federation] })).toEqual(['false', 'true'])
    expect(await says({ build: { rolldownOptions: { external: ['our-widget'] } } })).toEqual(['false', 'true'])
  })

  it('is not written into a server that the same config builds', async () => {
    const { environments } = await resolveConfig(config(project(), {}, { environments: { server: {} } }), 'build')
    expect(environments.client?.define?.[NAME]).toBe('false')
    expect(environments.server?.define?.[NAME]).toBeUndefined()
    expect(environments.ssr?.define?.[NAME]).toBeUndefined()
  })

  it('is found out for each browser build of a config with several', async () => {
    const files = { 'src/session.ts': SIGN_OUT }
    const vite: InlineConfig = { environments: { client: { define: { [NAME]: 'false' } }, admin: { consumer: 'client' } } }
    const plugin = pyreon()
    const { environments } = await resolveConfig({ ...config(project(files)), ...vite, plugins: [plugin] }, 'build')
    expect(environments.client?.define?.[NAME]).toBe('false')
    expect(environments.admin?.define?.[NAME]).toBe('true')
    expect((plugin.api as PyreonPluginApi).told).toEqual({ [NAME]: 'true' })
  })

  it('finds the package.json beside the config when the root is a folder of the project', async () => {
    const at = async (files: Record<string, string>, root: string, outDir = 'dist') => {
      const dir = project({ 'vite.config.js': 'export default {}\n', 'app/index.html': '', ...files })
      const { environments } = await resolveConfig({ ...config(dir), build: { outDir }, root: join(dir, root), configFile: join(dir, 'vite.config.js') }, 'build')

      return environments.client?.define?.[NAME]
    }
    expect(await at({}, 'app')).toBe('false')
    expect(await at({ 'shared/session.ts': SIGN_OUT }, 'app')).toBe('true')
    // Written beside the sources: they are read all the same.
    expect(await at({ 'app/session.ts': SIGN_OUT }, 'app', '.')).toBe('true')
    // Not in the folder of the config: nobody can tell what belongs to it.
    const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-users-flag-')))
    dirs.push(elsewhere)
    expect(await at({}, relative(dirs[0]!, elsewhere))).toBe('true')
  })

  it('does not read what a build wrote, wherever that is', async () => {
    const root = project({ 'src/server.ts': 'export const render = () => 1\n' })
    const written = { 'dist-ssr/server.js': SIGN_OUT, 'out/app.js': SIGN_OUT }
    await build(config(root, {}, { build: { ssr: 'src/server.ts', outDir: 'dist-ssr' } }))
    for (const [file, source] of Object.entries(written)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), source)
    }
    const flag = async (outDir: string) => (await resolveConfig(config(root, {}, { build: { outDir } }), 'build')).environments.client?.define?.[NAME]
    expect(await flag('out')).toBe('false')
    // The one an earlier build wrote is still known, the other one is a folder of the project now.
    expect(await flag('dist')).toBe('true')
  })
})

describe('the build log', () => {
  /** What the build of a project says about its users. */
  async function log(files: Record<string, string>, options?: PyreonPluginOptions, vite: InlineConfig = {}, command: 'build' | 'serve' = 'build'): Promise<string[]> {
    const said: string[] = []
    const customLogger = { ...createLogger('silent'), info: (text: string) => void said.push(text) }
    await resolveConfig({ ...config(project(files), options, vite), customLogger }, command)

    return said.filter((text) => text.includes('[Pyreon]'))
  }
  const shoot = { 'scripts/shoot.mjs': LOADS }

  it('has one line that names the file and the reason when the code stays because nobody can tell', async () => {
    expect(await log(shoot)).toEqual([
      '[Pyreon] The build keeps the code for signing a user out, because it cannot tell whether the app needs it: ' +
        'scripts/shoot.mjs loads a module whose name is only known when it runs. ' +
        'If nobody signs out, set `users: false` in the options of pyreon() in the Vite config. `users: true` keeps the code without this line.',
    ])
    // Also for a config with several browser builds.
    expect(await log(shoot, {}, { environments: { admin: { consumer: 'client' } } })).toHaveLength(1)
  })

  it('names three reasons at most', async () => {
    const [line = ''] = await log(Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((name) => [`scripts/${name}.mjs`, LOADS])))
    expect(line.match(/scripts\/\w\.mjs loads a module/g)).toHaveLength(3)
    expect(line).toContain('when it runs (and 2 more). If nobody signs out')
  })

  it.each<[string, InlineConfig, string]>([
    ['leaves modules to the browser', { build: { rolldownOptions: { external: ['our-widget'] } } }, '`build.rolldownOptions.external` leaves modules to the browser'],
    ['shares Pyreon', { plugins: [{ name: 'originjs:federation' }] }, 'a module federation shares Pyreon with other builds, or does not say what it shares'],
  ])('says so too for a build that %s', async (_what, vite, why) => {
    expect(await log({}, {}, vite)).toEqual([expect.stringContaining(`needs it: ${why}. If`)])
    expect(await log({ 'src/session.ts': SIGN_OUT }, {}, vite)).toEqual([])
  })

  it.each<[string, Parameters<typeof log>]>([
    ['nobody signs out', [{}]],
    ['the app signs a user out, whatever else cannot be told', [{ ...shoot, 'src/session.ts': SIGN_OUT }]],
    ['the app says `users: true`', [shoot, { users: true }]],
    ['the app says `users: false`', [shoot, { users: false }]],
    ['the config defines the name', [shoot, {}, { define: { [NAME]: 'true' } }]],
    ['it is the dev server', [shoot, {}, {}, 'serve']],
  ])('says nothing when %s', async (_when, args) => {
    expect(await log(...args)).toEqual([])
  })
})

describe('the build of an app that says `users: false`', () => {
  const options: PyreonPluginOptions = { users: false }
  const SAYS = 'but `users: false` in the options of pyreon() in the Vite config says that nobody signs out'

  it('has nothing of a reset, also with a script that loads what it is told to', async () => {
    const files = { 'scripts/shoot.mjs': LOADS }
    const code = await app({ files, options })
    expect(code).toContain('addEventListener')
    expect(code).not.toContain(REGISTRY)
    expect(code).toBe(await app({}))
    expect(code.length).toBeLessThan((await app({ files })).length)
  }, 60_000)

  it('stops with the name of the file when it signs a user out all the same', async () => {
    const files = { 'src/account.ts': SIGN_OUT, 'src/main.tsx': `${FILES['src/main.tsx']}addEventListener('sign-out', () => void import('./account').then((it) => it.signOut()))\n` }
    const failed = app({ files, options, vite: { build: { rolldownOptions: { output: { chunkFileNames: '[name].js' } } } } })
    await expect(failed).rejects.toThrow(`account.js uses resetScope() or <UserScope>, itself or through a sign-in of \`@pyreon/auth\`, ${SAYS}`)
    await expect(app({ ...GENERATED, options })).rejects.toThrow(SAYS)
    // Seen in the written files only.
    await expect(app({ ...GENERATED, options, before: [singleFile({ enforce: 'pre', order: 'pre', into: 'app.html' })] })).rejects.toThrow(`app.html uses resetScope()`)
  }, 60_000)

  it('may load Pyreon from outside the build, but not resetScope', async () => {
    const page = (code: string) => ({ files: { 'index.html': `${FILES['index.html']}<script type="module">${code}</script>` }, options })
    expect(await app(page("import { signal } from 'https://esm.sh/@pyreon/reactivity'; signal(0)"))).toContain('https://esm.sh/@pyreon/reactivity')
    await expect(app(page("import { resetScope } from 'https://esm.sh/@pyreon/reactivity'; resetScope('user')"))).rejects.toThrow(SAYS)
  }, 60_000)
})

describe('the build of an app without zero', () => {
  it('that signs nobody out has nothing of a reset', async () => {
    const code = await app({})
    expect(code).toContain('addEventListener')
    expect(code).not.toContain(REGISTRY)
    expect(code).not.toContain('__PYREON_USERS__')
    expect(code.length).toBeLessThan((await app({ options: { users: true } })).length)
  }, 60_000)

  it.each<[string, App]>([
    [
      'signs out from a chunk that loads when it is needed',
      { files: { 'src/account.ts': SIGN_OUT, 'src/main.tsx': `${FILES['src/main.tsx']}addEventListener('sign-out', () => void import('./account').then((it) => it.signOut()))\n` } },
    ],
    ['says `users: true`', { ...GENERATED, options: { users: true } }],
  ])('that %s registers what a reset clears', async (_name, one) => {
    const code = await app(one)
    expect(code).toContain(REGISTRY)
    expect(code).not.toContain(_NO_USERS)
  }, 60_000)

  describe.each<[string, Pick<App, 'before'>, Plugin?]>([
    ['', {}],
    [', also when a plugin moves the code into the page and deletes the file', {}, singleFile({ enforce: 'post' })],
    [', also when a plugin puts it there in a form nobody can read', {}, singleFile({ enforce: 'post', encode: true })],
    [', also when a plugin moves it into a page before anybody else sees it', { before: [singleFile({ enforce: 'pre', order: 'pre', into: 'app.html' })] }],
    [', also when a plugin writes it as a file of its own before that', { before: [singleFile({ enforce: 'pre', order: 'pre', into: 'app.mjs' })] }],
  ])('stops when nobody could see where resetScope comes from%s', (_how, more, after) => {
    it.each(Object.entries(HIDDEN))('(%s)', async (_from, hidden) => {
      const one = hidden()
      await expect(app({ ...one, ...more, vite: { ...one.vite, plugins: [after, one.vite?.plugins] } })).rejects.toThrow(
        /uses resetScope\(\) or <UserScope>.*a dependency that does not list the `@pyreon\/\*` package.*Set `users: true` in the options of pyreon\(\)/s,
      )
    }, 60_000)
  })

  describe('that leaves a module to the browser', () => {
    /** Leaves out one module. A plugin that leaves out every dependency (node-externals) leaves out Pyreon with them: the build stops. */
    const outside = (from: string, to = from): Plugin => ({
      name: 'outside',
      enforce: 'pre',
      resolveId: { order: 'pre', handler: (id) => (id === from ? { id: to, external: true } : null) },
    })
    const inPage = (code: string): Record<string, string> => ({ 'index.html': `${FILES['index.html']}<script type="module">${code}</script>` })

    it.each<[string, App, string]>([
      ['a page loads', { files: inPage("import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'; initializeApp({})") }, 'https://www.gstatic.com/firebasejs'],
      [
        'a dependency loads',
        {
          files: {
            'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "our-chart": "*" } }',
            'node_modules/our-chart/package.json': '{ "name": "our-chart", "type": "module", "main": "index.js" }',
            'node_modules/our-chart/index.js': "export const draw = () => import('https://cdn.example.com/draw.js')\n",
            'src/main.tsx': `import { draw } from 'our-chart'\n${FILES['src/main.tsx']}void draw()\n`,
          },
        },
        'https://cdn.example.com/draw.js',
      ],
      ['of Vite that a plugin leaves out', { files: { 'src/main.tsx': `import 'vite/modulepreload-polyfill'\n${FILES['src/main.tsx']}` }, vite: { plugins: [outside('vite/modulepreload-polyfill')] } }, 'vite/modulepreload-polyfill'],
    ])('is written without a reset when that is one %s', async (_which, one, loaded) => {
      const code = await app(one)
      expect(code).toContain(loaded)
      expect(code).not.toContain(REGISTRY)
    }, 60_000)

    it.each<[string, App]>([
      ['imports it in the page', { files: inPage("import { signal } from 'https://esm.sh/@pyreon/reactivity'; signal(0)") }],
      ['loads it when it is needed', { files: { 'src/main.tsx': `${FILES['src/main.tsx']}void import('https://esm.sh/@pyreon/reactivity')\n` } }],
      ['has a plugin that leaves it out', { vite: { plugins: [outside('@pyreon/reactivity')] } }],
      ['has a plugin that loads it from a folder', { vite: { plugins: [outside('@pyreon/reactivity', '/shared/@pyreon/reactivity.js')] } }],
    ])('stops when that is Pyreon, and the app %s', async (_how, one) => {
      await expect(app(one)).rejects.toThrow(/loads ".*@pyreon\/reactivity(?:\.js)?" from outside the build.*Keep it in the bundle.*Set `users: true` in the options of pyreon\(\)/s)
      expect(await app({ ...one, options: { users: true } })).toContain('@pyreon/reactivity')
    }, 60_000)

    it('stops when a file imports resetScope from there, whatever the module is called', async () => {
      const one = HIDDEN['a dependency that does not list it']!()
      const vite: InlineConfig = { plugins: [outside('@pyreon/reactivity', 'https://cdn.example.com/signals.js')] }
      await expect(app({ ...one, vite })).rejects.toThrow(/uses resetScope\(\) or <UserScope>.*Set `users: true` in the options of pyreon\(\)/s)
      expect(await app({ ...one, vite, options: { users: true } })).toContain('https://cdn.example.com/signals.js')
    }, 60_000)

    it('is written when a dependency has a resetScope of its own', async () => {
      const files = {
        'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "our-chart": "*" } }',
        'node_modules/our-chart/package.json': '{ "name": "our-chart", "type": "module", "main": "index.js" }',
        'node_modules/our-chart/scope.js': 'export const resetScope = (name) => console.log(name)\n',
        'node_modules/our-chart/late.js': "import 'vite/modulepreload-polyfill'\nimport { resetScope } from './scope.js'\nresetScope('late')\n",
        'node_modules/our-chart/index.js': "import { resetScope } from './scope.js'\nexport const draw = () => (resetScope('main'), import('./late.js'))\n",
        'src/main.tsx': `import { draw } from 'our-chart'\n${FILES['src/main.tsx']}void draw()\n`,
      }
      const vite: InlineConfig = { plugins: [outside('vite/modulepreload-polyfill')], build: { rolldownOptions: { output: { minifyInternalExports: false } } } }
      expect(await app({ files, vite })).toMatch(/import ?\{[^}]*\bresetScope\b[^}]*\} ?from ?"\.\//)
    }, 60_000)
  })

  it('is written when its pages only quote what a build and a sign-out say', async () => {
    const said = await app(GENERATED).catch((err: Error) => err.message)
    const quote = `${String(said)} [Pyreon] resetScope() was not found in the app when it was built: what clears the memory of a page was left out`
    const page: Plugin = { name: 'page', transform: (code, id) => (id.endsWith('.page') ? { code: `export default ${JSON.stringify(code)}`, moduleType: 'js', map: null } : null) }
    const files = {
      'index.html': `${FILES['index.html']}<p>${quote}</p>`,
      'src/help.page': quote,
      'src/main.tsx': `import help from './help.page'\n${FILES['src/main.tsx']}document.title = help\n`,
    }
    const code = await app({ files, vite: { plugins: [page] } })
    expect(code).toContain('uses resetScope() or <UserScope>')
    expect(code).not.toContain(REGISTRY)
  }, 60_000)

  it('is written when its files only load each other', async () => {
    const code = await app({ files: { 'src/late.ts': 'export const late = 1\n', 'src/main.tsx': `${FILES['src/main.tsx']}void import('./late')\n` }, vite: { plugins: [singleFile({ enforce: 'post', keep: true })] } })
    expect(code).toContain('late')
    expect(code).not.toContain(REGISTRY)
  }, 60_000)

  it('leaves the name in a server build with packages outside', async () => {
    const vite: InlineConfig = { build: { ssr: 'src/main.tsx' }, ssr: { external: ['@pyreon/core'], resolve: { conditions: ['bun'] } } }
    const code = await app({ vite })
    expect(code).toMatch(/from ?"@pyreon\/core"/)
    expect(code).toContain(NAME)
  }, 60_000)
})

describe('of the exports of @pyreon/auth', () => {
  const SIGN_INS = ['createAuth', 'useOidc']
  const using = (names: string[]): Record<string, string> => ({
    'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "@pyreon/auth": "*" } }',
    'src/main.tsx': `import { ${names.join(', ')} } from '@pyreon/auth'\n${FILES['src/main.tsx']}addEventListener('use', () => console.log(${names.join(', ')}))\n`,
  })

  it('none but the sign-ins brings a reset with it', async () => {
    const all = Object.keys((await import(join(WORKSPACE, 'fundamentals/auth/src/index.ts'))) as object)
    expect(all).toEqual(expect.arrayContaining(SIGN_INS))
    const code = await app({ files: using(all.filter((name) => !SIGN_INS.includes(name))) })
    expect(code).toContain('addEventListener')
    expect(code).not.toContain(REGISTRY)
  }, 60_000)

  it.each(SIGN_INS)('%s does', async (name) => {
    expect(await app({ files: using([name]) })).toContain(REGISTRY)
    await expect(app({ files: using([name]), vite: { define: { [NAME]: 'false' } } })).rejects.toThrow(/uses resetScope\(\).*a sign-in of `@pyreon\/auth`/s)
  }, 60_000)

  /** Where the import stands, when no source of the app names the package. */
  const HIDDEN: Record<string, App> = {
    'in a file outside the project, under an alias': {
      files: { 'src/main.tsx': `import '~session'\n${FILES['src/main.tsx']}` },
      vite: { resolve: { alias: { '~session': '\0session' } } },
    },
    'in the "imports" of its package.json': {
      files: {
        'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "@pyreon/auth": "*" }, "imports": { "#auth": "@pyreon/auth" } }',
        'src/main.tsx': `import { useOidc } from '#auth'\nonclick = () => console.log(useOidc)\n${FILES['src/main.tsx']}`,
      },
    },
    'in a script of the HTML': {
      files: { 'index.html': '<div id="app"></div><script type="module">import { useOidc } from "@pyreon/auth"; onclick = () => console.log(useOidc)</script>' },
    },
    'in a virtual module': { files: { 'src/main.tsx': `import 'virtual:session'\n${FILES['src/main.tsx']}` } },
  }
  const session: Plugin = {
    name: 'session',
    resolveId: (id) => (id === 'virtual:session' || id === '\0session' ? '\0session.js' : undefined),
    load: (id) => (id === '\0session.js' ? 'import { useOidc } from "@pyreon/auth"\nonclick = () => console.log(useOidc)' : undefined),
  }

  it.each(Object.keys(HIDDEN))('a sign-in that stands %s counts too', async (where) => {
    const { files, vite } = HIDDEN[where]!
    expect(await app({ files: { 'package.json': using([])['package.json']!, ...files }, ...(vite && { vite }), before: [session] })).toContain(REGISTRY)
  }, 60_000)
})

describe('an app written for React', () => {
  const counter = (more: string): Record<string, string> => ({
    'package.json': '{ "dependencies": { "@pyreon/react-compat": "*" } }',
    'src/main.tsx':
      "import { useState } from 'react'\nimport { createRoot } from 'react-dom/client'\n" +
      'function App() { const [n, set] = useState(0); return <button onClick={() => set(n + 1)}>{n}</button> }\n' +
      `createRoot(document.getElementById('app')!).render(<App />)\n${more}`,
  })

  it('has nothing of a reset either, unless it signs somebody out', async () => {
    const options: PyreonPluginOptions = { compat: 'react' }
    const plain = await app({ files: counter(''), options })
    expect(plain).toContain('addEventListener')
    expect(plain).not.toContain(REGISTRY)
    expect(await app({ files: { ...counter("void import('./account')\n"), 'src/account.ts': SIGN_OUT }, options })).toContain(REGISTRY)
  }, 60_000)
})

describe('a library', () => {
  const lib = (root: string, external: string[]) => build(config(root, {}, { build: { minify: false, lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'index' }, rolldownOptions: { external } } }))

  it('keeps the name, also with Pyreon built in', async () => {
    const root = project({ 'src/index.ts': "export { signal } from '@pyreon/reactivity'\n" })
    await lib(root, [])
    expect(written(join(root, 'dist'))).toContain(NAME)
  }, 60_000)

  it.each<[string, string, boolean]>([
    ['that signs nobody out', "import { signal } from '@pyreon/reactivity'\nexport const run = () => signal(1)()\n", false],
    ['with a sign-out', `${SIGN_OUT}export const run = signOut\n`, true],
  ])('%s decides for the app that uses it', async (_name, source, users) => {
    const root = project({ 'src/index.ts': source })
    await lib(root, ['@pyreon/reactivity'])
    const code = await app({
      files: {
        'package.json': '{ "dependencies": { "@pyreon/runtime-dom": "*", "our-kit": "*" } }',
        'node_modules/our-kit/package.json': '{ "name": "our-kit", "type": "module", "main": "index.js", "dependencies": { "@pyreon/reactivity": "*" } }',
        'node_modules/our-kit/index.js': written(join(root, 'dist')),
        'src/main.tsx': `import { run } from 'our-kit'\n${FILES['src/main.tsx']}addEventListener('run', () => void run())\n`,
      },
    })
    expect(code.includes(REGISTRY)).toBe(users)
    expect(code).not.toContain(_NO_USERS)
  }, 60_000)
})
