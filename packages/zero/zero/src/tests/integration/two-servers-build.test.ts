/**
 * One process runs one server renderer. Real builds of one app, loaded by a
 * process of its own: a second server does not load, from its own file or from
 * the same one, and the first one goes on.
 */
import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const ROOT = resolve(import.meta.dirname, '.tmp-fixture-two-servers')
const FIRST = './dist-a/server/entry-server.js'
const SECOND = './dist-b/server/entry-server.js'
const BOTH = './dist-both/both.js'

const HELLO = `import { currentRequest } from '@pyreon/server'

export default function Hello() {
  return <h1>{'Hello ' + (currentRequest()?.headers.get('x-name') ?? 'nobody')}</h1>
}
`

const STYLED = `import { createGlobalStyle, keyframes, styled } from '@pyreon/styler'

const fade = keyframes\`from { opacity: 0.25 }\`
const Global = createGlobalStyle\`body { margin: 7px }\`
const Title = styled('h1')\`color: rgb(1, 2, 3); animation: \${fade} 1s;\`

export default function Styled() {
  return <main><Global /><Title>Styled</Title></main>
}
`

/** The styler loads before the renderer, so that of a refused server has run already. */
const ENTRY = `import { sheet } from '@pyreon/styler'
import { createServer } from '@pyreon/zero/server'
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'

sheet.getStyleTag()

export default createServer({ routes, routeMiddleware, apiRoutes })
`

beforeAll(async () => {
  cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), ROOT, { recursive: true })
  writeFileSync(join(ROOT, 'src/routes/hello.tsx'), HELLO)
  writeFileSync(join(ROOT, 'src/routes/styled.tsx'), STYLED)
  writeFileSync(join(ROOT, 'src/entry-server.ts'), ENTRY)
  // The styler is no dependency of zero.
  mkdirSync(join(ROOT, 'node_modules/@pyreon'), { recursive: true })
  symlinkSync(resolve(import.meta.dirname, '../../../../../ui-system/styler'), join(ROOT, 'node_modules/@pyreon/styler'))
  await build({
    cacheDir: testCacheDir(),
    root: ROOT,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin({ mode: 'isr', isr: { revalidate: 60, sharedCache: {} } })],
    build: { outDir: 'dist-a', emptyOutDir: true },
  })
  cpSync(join(ROOT, 'dist-a'), join(ROOT, 'dist-b'), { recursive: true })
  writeFileSync(join(ROOT, 'both.js'), `export { default as a } from '${FIRST}'\nexport { default as b } from '${SECOND}'\n`)
  await build({
    cacheDir: testCacheDir(),
    root: ROOT,
    configFile: false,
    logLevel: 'error',
    build: { ssr: 'both.js', outDir: 'dist-both', rollupOptions: { output: { codeSplitting: false } } },
    ssr: { noExternal: true },
  })
}, 180_000)

afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

/** What `script` logs, in a production process. `ask(server, path, name)` gives the state of the cache, the header and the text. */
async function run(script: string, check?: string, runtime = process.execPath): Promise<unknown> {
  const { PYREON_SINGLE_INSTANCE: _, ...env } = process.env
  const source = `
const ask = async (server, path, name = 'x') => {
  const res = await server(new Request('https://site.test' + path, { headers: { 'x-name': name } }))
  const [, text] = /<h1[^>]*>(.*?)<\\/h1>/.exec(await res.text()) ?? []
  return [res.headers.get('x-isr-cache'), res.headers.get('cache-control'), text]
}
const styles = async (server) => {
  const html = await (await server(new Request('https://site.test/styled'))).text()
  return ['opacity: 0.25', 'margin: 7px', 'rgb(1, 2, 3)'].filter((rule) => html.replaceAll(/\\s*([:,])\\s*/g, '$1 ').includes(rule))
}
const load = async (file) => (await import(file)).default
const refused = (file) => import(file).then(() => 'loaded', (err) => err.message)
const say = (value) => console.log('RESULT' + JSON.stringify(value))
${script}`
  const { stdout } = await promisify(execFile)(runtime, [...(runtime === process.execPath ? ['--input-type=module'] : []), '-e', source], {
    cwd: ROOT,
    env: { ...env, NODE_ENV: 'production', ...(check && { PYREON_SINGLE_INSTANCE: check }) },
  })

  return JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6))
}

const SHARED = 'public, max-age=0, s-maxage=60'
const about = (state: string, header: string) => [state, header, 'About']
const hello = (name: string) => ['BYPASS', expect.stringMatching(/^private/), `Hello ${name}`]
const PAGES = `[await ask(a, '/about'), await ask(a, '/about'), await ask(a, '/hello', 'ann'), await ask(a, '/hello', 'bob')]`
const SEEN = [about('MISS', SHARED), about('HIT', expect.stringContaining('public') as never), hello('ann'), hello('bob')]
const REFUSED = /^\[Pyreon\] A second copy of @pyreon\/runtime-server was loaded in this process\.[^]*a process of its own/

it.each([['Node', process.execPath], ['Bun', 'bun']])('%s: one server caches its pages', async (_name, runtime) => {
  expect(await run(`const a = await load('${FIRST}'); say(${PAGES})`, undefined, runtime)).toEqual(SEEN)
})

describe.each([undefined, 'warn', 'silent'])('PYREON_SINGLE_INSTANCE=%s', (check) => {
  it('one file with two servers does not load', async () => {
    expect(await run(`say(await refused('${BOTH}'))`, check)).toMatch(REFUSED)
  })

  it('the second of two files does not load, and the first server goes on', async () => {
    const [text, ...pages] = (await run(
      `const a = await load('${FIRST}')
const open = ask(a, '/hello', 'cid')
const text = await refused('${SECOND}')
say([text, await open, ...${PAGES}])`,
      check,
    )) as unknown[]
    expect(text).toMatch(REFUSED)
    expect(pages).toEqual([hello('cid'), ...SEEN])
  })

  it('a page of the first server keeps every style rule', async () => {
    const seen = await run(`const a = await load('${FIRST}'); await refused('${SECOND}'); say(await styles(a))`, check)
    expect(seen).toEqual(['opacity: 0.25', 'margin: 7px', 'rgb(1, 2, 3)'])
  })
})
