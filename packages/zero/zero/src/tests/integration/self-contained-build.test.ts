/**
 * Vercel uploads the function folder and no `node_modules`, so the server in it
 * holds its npm packages. Real builds of one small app: the function is copied
 * to a folder that has no `node_modules` above it and answers from there over
 * http, called by the rule of Vercel's launcher, in a process of its own.
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { actionId } from '../../actions-transform'
import { bunAdapter, cloudflareAdapter, netlifyAdapter, nodeAdapter, vercelAdapter } from '../../adapters'
import type { Adapter, ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const WORK = resolve(import.meta.dirname, '.tmp-fixture-self-contained')
const LAUNCHER = resolve(import.meta.dirname, '../../../../../../scripts/_vercel-launcher.mjs')
const OUTSIDE = mkdtempSync(join(tmpdir(), 'zero-self-contained-'))

/** What a package tries and can do without: it goes on with the error of the runtime. */
const TRIED = ['not-installed', './addon.node', 'addon-lib', './no-file', 'esm-lib/not-exported']

const PACKAGES: Record<string, string> = {
  'esm-lib/package.json': '{ "name": "esm-lib", "version": "1.0.0", "type": "module", "exports": "./index.js" }',
  'esm-lib/index.js': `export { nested as name } from 'nested-lib'`,
  'esm-lib/node_modules/nested-lib/package.json': '{ "name": "nested-lib", "version": "1.0.0", "type": "module", "exports": { "bun": "./other.js", "browser": "./other.js", "node": "./node.js" } }',
  'esm-lib/node_modules/nested-lib/other.js': `export const nested = 'the wrong build'`,
  'esm-lib/node_modules/nested-lib/node.js': `export const nested = 'a package'`,
  'cjs-lib/package.json': '{ "name": "cjs-lib", "version": "1.0.0", "main": "index.js" }',
  'cjs-lib/index.js': `const { basename } = require('path')
const tried = []
${TRIED.map((id) => `try { require('${id}'); tried.push('loaded') } catch (err) { tried.push(err.code) }`).join('\n')}
module.exports = (path) => [basename(path), ...tried].join(' ')`,
  'cjs-lib/addon.node': '\0 no JavaScript',
  'addon-lib/package.json': '{ "name": "addon-lib", "version": "1.0.0", "main": "addon.node" }',
  'addon-lib/addon.node': '\0 no JavaScript',
  'lazy-lib/package.json':
    '{ "name": "lazy-lib", "version": "1.0.0", "type": "module", "exports": "./index.js", "peerDependencies": { "optional-peer": "1" }, "peerDependenciesMeta": { "optional-peer": { "optional": true } } }',
  // An adapter that the app does not use, with its peer: `import()` keeps the rest of the package working.
  'half-lib/package.json': '{ "name": "half-lib", "version": "1.0.0", "type": "module", "sideEffects": false, "exports": "./index.js" }',
  'half-lib/index.js': `export { unused } from './unused.js'\nexport const adapter = () => import('./adapter.js').then(() => 'loaded', (err) => err.code)`,
  'half-lib/adapter.js': `import 'adapter-peer'`,
  'half-lib/unused.js': `import { peer } from 'unused-peer'\nexport const unused = () => peer`,
  // Several builds: one for each place, and what a bundler takes by default.
  'many-lib/package.json':
    '{ "name": "many-lib", "version": "1.0.0", "type": "module", "exports": { "bun": "./bun.js", "worker": "./worker.js", "browser": "./browser.js", "node": "./node.js", "default": "./default.js" } }',
  ...Object.fromEntries(['bun', 'worker', 'browser', 'node', 'default'].map((name) => [`many-lib/${name}.js`, `export const build = 'build for ${name}'`])),
  'lazy-lib/index.js': `const code = (load) => load().catch((err) => err.code)
export const missing = () => Promise.all([code(() => import('optional-peer')), code(() => import('not-installed'))])`,
}

const page = (body: string, head = '') => `import { useLoaderData } from '@pyreon/router'
${head}
export default function Page() {
  const data = useLoaderData<{ text: string }>()
  return <h1>{data().text}</h1>
}
export async function loader() {
  ${body}
}
`

const HOME = page(`return { text: 'Hello from ' + name }`, `import { name } from 'esm-lib'`)

const ROUTES = {
  'index.tsx': HOME,
  'commonjs.tsx': page(`return { text: read('/a/file.txt') }`, `import read from 'cjs-lib'`),
  'lazy.tsx': page(`return { text: (await (await import('lazy-lib')).missing()).join(' ') }`),
  'native.tsx': page(`return { text: String(await import('sharp').then(() => 'sharp', () => 'no sharp')) }`),
  'file.tsx': `import { name } from 'esm-lib'\nexport const renderMode = 'ssg'\nexport default () => <h1>{'A file from ' + name}</h1>\n`,
}

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}

/** What the last build said in `logger.warn`. */
let warnings: string[] = []

/** `files` lie beside `src/routes`. A package in `packages` is linked into `node_modules`, as a workspace does it. */
async function buildApp(
  name: string,
  adapter: Adapter,
  mode: ZeroConfig['mode'],
  routes: Record<string, string>,
  files: Record<string, string> = {},
): Promise<string> {
  const root = join(WORK, name)
  warnings = []
  cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), root, { recursive: true })
  rmSync(join(root, 'src/routes'), { recursive: true })
  write(join(root, 'src/routes'), routes)
  write(join(root, 'node_modules'), PACKAGES)
  write(root, files)
  for (const pkg of ['built', 'unbuilt', 'runtimes']) {
    if (!files[`packages/${pkg}/package.json`]) continue
    mkdirSync(join(root, 'node_modules/@acme'), { recursive: true })
    symlinkSync(join(root, 'packages', pkg), join(root, 'node_modules/@acme', pkg), 'dir')
  }
  // Without a `package.json` of its own, the app is a part of the package that this test lies in, and finds zero by its name.
  if (files['package.json']) {
    mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
    symlinkSync(resolve(import.meta.dirname, '../../..'), join(root, 'node_modules/@pyreon/zero'), 'dir')
  }
  // Mode 'auto' reads the routes of the working directory when the plugin is made.
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
  const zero = zeroPlugin({ mode, adapter })
  cwd.mockRestore()
  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    customLogger: { ...createLogger('error'), warn: (text) => warnings.push(text) },
    plugins: [pyreon(), ...zero],
    build: { outDir: 'dist', emptyOutDir: true },
  })

  return root
}

/** Copies the function out of the repo, starts it in a new process and gives status and heading, or else the text, of each answer. */
async function ask(root: string, func: string, requests: (string | [path: string, init: RequestInit])[]): Promise<unknown> {
  const dir = mkdtempSync(join(OUTSIDE, 'func-'))
  cpSync(join(root, '.vercel/output/functions', func), dir, { recursive: true })
  const index = JSON.stringify(join(dir, 'index.js'))
  // Vercel calls the default export of an edge function with the Request.
  const send = readFileSync(join(dir, '.vc-config.json'), 'utf8').includes('"edge"')
    ? `const { default: handler } = await import(${index})
const send = (path, init) => handler(new Request('https://site.test' + path, init))`
    : `const { serveVercelFunction } = await import(${JSON.stringify(LAUNCHER)})
const origin = await serveVercelFunction(${index})
const send = (path, init) => fetch(origin + path, init)`
  const source = `${send}
const answers = []
for (const request of ${JSON.stringify(requests)}) {
  const [path, init] = [request].flat()
  const res = await send(path, init)
  const text = await res.text()
  answers.push([res.status, /<h1[^>]*>(.*?)<\\/h1>/.exec(text)?.[1] ?? text])
}
console.log('RESULT' + JSON.stringify(answers))
process.exit(0)`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: 'production' },
  })

  return JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6))
}

afterAll(() => {
  rmSync(WORK, { recursive: true, force: true })
  rmSync(OUTSIDE, { recursive: true, force: true })
})

describe.each(['ssr', 'isr', 'auto'] as const)("the Vercel function of mode '%s'", (mode) => {
  let root: string
  beforeAll(async () => {
    root = await buildApp(mode, vercelAdapter(), mode, ROUTES)
  }, 120_000)

  it('answers without node_modules', async () => {
    expect(await ask(root, 'ssr.func', ['/', '/commonjs', '/lazy', '/native'])).toEqual([
      [200, 'Hello from a package'],
      [200, ['file.txt', ...TRIED.map(() => 'MODULE_NOT_FOUND')].join(' ')],
      [200, 'ERR_MODULE_NOT_FOUND ERR_MODULE_NOT_FOUND'],
      [200, 'no sharp'],
    ])
  })

  it('says nothing about the imports that a package can do without', () => {
    expect(warnings.filter((text) => text.includes('[Pyreon]'))).toEqual([])
  })

  it('has no build tool in it', () => {
    expect(readdirSync(join(root, '.vercel/output/functions/ssr.func/assets')).filter((file) => /postcss|jiti/.test(file))).toEqual([])
  })

  it('leaves the prerendered page as it was', () => {
    expect(readFileSync(join(root, '.vercel/output/static/file/index.html'), 'utf8')).toContain('A file from a package')
  })
})

it('a request body reaches the function: an API route, a server action, a form post to a page', async () => {
  const root = await buildApp('post', vercelAdapter(), 'ssr', {
    'index.tsx': `import { defineAction } from '@pyreon/zero/actions'
export const greet = defineAction(async (ctx) => 'Hello ' + (ctx.json as { name: string }).name)
export default () => <button onClick={() => greet({ name: 'Ann' })}>Greet</button>
`,
    'api/echo.ts': `export const POST = async ({ request }: { request: Request }) => new Response('echo ' + (await request.text()))\n`,
    'form.tsx': `import { defineAction, fail, useSubmission } from '@pyreon/zero/actions'
export const action = defineAction(async ({ formData }) => fail(422, { error: 'No ' + formData?.get('name') }))
export default () => <h1>{() => useSubmission(action).result()?.error}</h1>
`,
  })
  const post = (body: string, type: string): RequestInit => ({ method: 'POST', body, headers: { 'content-type': type, 'sec-fetch-site': 'same-origin' } })
  expect(
    await ask(root, 'ssr.func', [
      ['/api/echo', post('one', 'text/plain')],
      [`/_zero/actions/${actionId('src/routes/index.tsx', 'greet')}`, post('{ "name": "Ann" }', 'application/json')],
      ['/form', post('name=Bob', 'application/x-www-form-urlencoded')],
    ]),
  ).toEqual([
    [200, 'echo one'],
    [200, '"Hello Ann"'],
    [422, 'No Bob'],
  ])
}, 120_000)

it('each function takes the build of a package that is for its runtime', async () => {
  const which = page('return { text: build }', `import { build } from 'many-lib'`)
  const root = await buildApp('split', vercelAdapter({ runtime: 'edge' }), 'ssr', {
    'index.tsx': which,
    'node.tsx': `export const runtime = 'nodejs'\n${which}`,
  })
  expect(await ask(root, 'ssr.func', ['/'])).toEqual([[200, 'build for worker']])
  expect(await ask(root, 'ssr-node.func', ['/node'])).toEqual([[200, 'build for node']])
}, 120_000)

it('a static import that a package makes and that is not there: the build names it', async () => {
  const root = await buildApp('adapter', vercelAdapter(), 'ssr', { 'index.tsx': page('return { text: await adapter() }', `import { adapter } from 'half-lib'`) })
  expect(warnings.filter((text) => text.includes('[Pyreon]'))).toEqual([
    expect.stringMatching(/"half-lib" imports "adapter-peer".*loads .*\/node_modules\/half-lib\/adapter\.js\. Install "adapter-peer"/),
  ])
  expect(await ask(root, 'ssr.func', ['/'])).toEqual([[200, 'ERR_MODULE_NOT_FOUND']])
}, 120_000)

it('a file that a package lacks, a module of another runtime and a native package: the build names each, and proposes to install none', async () => {
  const files = {
    'node_modules/torn-lib/package.json': '{ "name": "torn-lib", "version": "1.0.0", "type": "module", "exports": "./index.js" }',
    'node_modules/torn-lib/index.js': `export const parts = () => Promise.allSettled([import('./torn.js'), import('./worker.js'), import('./image.js')])`,
    'node_modules/torn-lib/torn.js': `import './gone.js'`,
    'node_modules/torn-lib/worker.js': `import 'cloudflare:workers'`,
    'node_modules/torn-lib/image.js': `import sharp from 'sharp'\nexport default sharp`,
  }
  const index = page('return { text: String((await parts()).length) }', `import { parts } from 'torn-lib'`)
  const own = page('return { text: typeof sharp }', `import sharp from 'sharp'`)
  await buildApp('torn', vercelAdapter(), 'ssr', { 'index.tsx': index, 'image.tsx': own }, files)
  expect(warnings.filter((text) => text.includes('[Pyreon]')).sort()).toEqual([
    expect.stringMatching(/"torn-lib" imports "\.\/gone\.js".*loads .*\/torn-lib\/torn\.js\.$/),
    expect.stringMatching(/"torn-lib" imports "cloudflare:workers".*loads .*\/torn-lib\/worker\.js\.$/),
    expect.stringMatching(/"torn-lib" imports "sharp", a native package.*loads .*\/torn-lib\/image\.js/),
    expect.stringMatching(/Your app imports "sharp", a native package.*loads .*\/src\/routes\/image\.tsx/),
  ])
}, 120_000)

it('a server that runs beside its node_modules imports the packages from there', async () => {
  const root = await buildApp('node', nodeAdapter(), 'ssr', { 'index.tsx': HOME })
  const files = readdirSync(join(root, 'dist/server'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.js'))
  const code = files.map((file) => readFileSync(join(root, 'dist/server', file), 'utf8')).join('\n')
  expect(code).toMatch(/from\s*["']esm-lib["']/)
}, 120_000)

/** The packages of the user's own workspace: the source under `bun`, and built files of an older state, or none. */
const WORKSPACE: Record<string, string> = Object.fromEntries(
  ['built', 'unbuilt'].flatMap((name) => [
    [`packages/${name}/package.json`, `{ "name": "@acme/${name}", "version": "1.0.0", "type": "module", "exports": { "bun": "./src/index.ts", "import": "./dist/index.js" } }`],
    [`packages/${name}/src/index.ts`, `export const text: string = 'acme ${name} from src'\n`],
  ]),
)

WORKSPACE['packages/built/dist/index.js'] = `export const text = 'acme built from dist'\n`

// With a `node` beside it, `bun` is a build for Bun and not the source. The app chooses by runtime in the same way.
WORKSPACE['packages/runtimes/package.json'] =
  '{ "name": "@acme/runtimes", "version": "1.0.0", "type": "module", "exports": { "bun": "./bun.js", "node": "./node.js", "default": "./other.js" } }'

WORKSPACE['package.json'] = '{ "name": "app", "type": "module", "imports": { "#db": { "bun": "./db.bun.js", "node": "./db.node.js", "default": "./db.other.js" } } }'

for (const runtime of ['bun', 'node', 'other']) {
  WORKSPACE[`packages/runtimes/${runtime}.js`] = `export const text = 'acme runtimes for ${runtime}'\n`
  WORKSPACE[`db.${runtime}.js`] = `export const text = 'acme db for ${runtime}'\n`
}

WORKSPACE['src/entry-client.ts'] = `import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n`

it.each([
  ['node', nodeAdapter(), ['node']],
  ['bun', bunAdapter(), ['bun']],
  ['netlify', netlifyAdapter(), ['node']],
  ['cloudflare', cloudflareAdapter(), ['other']],
  ['vercel', vercelAdapter(), ['node']],
  // Beside the function for the edge, `dist` has the server for Node.
  ['vercel, at the edge', vercelAdapter({ runtime: 'edge' }), ['node', 'other']],
])('%s: a package linked from a workspace gives its source to the browser and to the server', async (name, adapter, runtimes) => {
  const index = `import { text as a } from '@acme/built'\nimport { text as b } from '@acme/unbuilt'
import { text as c } from '@acme/runtimes'\nimport { text as d } from '#db'
export default () => <h1>{[a, b, c, d].join(', ')}</h1>\n`
  const root = await buildApp(`workspace-${name.replaceAll(/\W+/g, '-')}`, adapter, 'ssr', { 'index.tsx': index }, WORKSPACE)
  // Not all of `root`: `readdirSync` follows the link to zero, and the app lies in there.
  const output = ['dist', '.vercel'].filter((folder) => existsSync(join(root, folder)))
  const scripts = output.flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' }).map((file) => join(folder, file))).filter((file) => file.endsWith('.js'))
  const textsIn = (files: string[]) => [...new Set(files.flatMap((file) => readFileSync(join(root, file), 'utf8').match(/acme \w+ (?:from|for) \w+/g) ?? []))].sort()
  const isServer = (file: string) => /server|functions/.test(file)
  const source = ['acme built from src', 'acme unbuilt from src']
  const forRuntimes = (its: string[]) => [source[0], ...its.map((it) => `acme db for ${it}`), ...its.map((it) => `acme runtimes for ${it}`), source[1]]
  expect(textsIn(scripts.filter((file) => !isServer(file)))).toEqual(forRuntimes(['other']))
  expect(textsIn(scripts.filter(isServer))).toEqual(forRuntimes(runtimes))
}, 120_000)

// pnpm keeps the packages that `@pyreon/part` uses beside it. The server cannot
// import `deep-lib` by name from its own folder, so its bundle holds it.
it.each([
  ['node', nodeAdapter(), 'node'],
  ['netlify', netlifyAdapter(), 'node'],
  ['cloudflare', cloudflareAdapter(), 'worker'],
  ['own worker', { name: 'own', capabilities: { edgeRoutes: 'native' }, build: async () => {} } satisfies Adapter, 'worker'],
  ['bun', bunAdapter(), 'bun'],
])('the %s server holds the build for its runtime of a package that only another package finds', async (name, adapter, runtime) => {
  const store = 'node_modules/.pnpm/@pyreon+part@1.0.0/node_modules'
  const files: Record<string, string> = {
    [`${store}/@pyreon/part/package.json`]: '{ "name": "@pyreon/part", "version": "1.0.0", "type": "module" }',
    [`${store}/@pyreon/part/index.js`]: `export { build } from 'deep-lib'`,
  }
  for (const [file, text] of Object.entries(PACKAGES)) {
    if (file.startsWith('many-lib/')) files[`${store}/${file.replace('many-lib', 'deep-lib')}`] = text.replace('many-lib', 'deep-lib')
  }
  const index = page('return { text: build }', `import { build } from '../../${store}/@pyreon/part/index.js'`)
  const root = await buildApp(`store-${name.replace(' ', '-')}`, adapter, 'ssr', { 'index.tsx': index }, files)
  const server = readdirSync(join(root, 'dist'), { recursive: true, encoding: 'utf8' }).filter((file) => /server.*\.js$/.test(file))
  const builds = server.flatMap((file) => readFileSync(join(root, 'dist', file), 'utf8').match(/build for \w+/g) ?? [])
  expect([...new Set(builds)]).toEqual([`build for ${runtime}`])
}, 120_000)

it('an import of the app that does not resolve stops the build', async () => {
  await expect(buildApp('typo', vercelAdapter(), 'ssr', { 'index.tsx': `import 'not-installed'\n${HOME}` })).rejects.toThrow(/not-installed/)
}, 120_000)

it('so does one of a `@pyreon/*` package, wherever the package manager puts it', async () => {
  const folder = 'node_modules/.pnpm/@pyreon+part@1.0.0/node_modules/@pyreon/part'
  const files = { [`${folder}/package.json`]: '{ "name": "@pyreon/part", "version": "1.0.0", "type": "module" }', [`${folder}/index.js`]: `import 'not-installed'` }
  await expect(buildApp('pnpm', vercelAdapter(), 'ssr', { 'index.tsx': `import '../../${folder}/index.js'\n${HOME}` }, files)).rejects.toThrow(/not-installed/)
}, 120_000)
