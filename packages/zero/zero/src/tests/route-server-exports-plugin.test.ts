/**
 * The transform in a dev server and in a build: which files and which side it
 * applies to, and that both sides follow one rule.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { build, createServer, type Plugin, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routeServerExportsPlugin } from '../route-server-exports'
import { testCacheDir } from './vite-test-cache'

const PAGE = [
  "import { gate } from '../gate'",
  "import { title } from '../title'",
  'export const middleware = gate(1)',
  'export default function Page() { return title }',
].join('\n')

let root = ''
let server: ViteDevServer | undefined

function write(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

async function serve(plugins: Plugin[] = [], at = root): Promise<ViteDevServer> {
  server = await createServer({
    cacheDir: testCacheDir(),
    root: at,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, watch: null, ws: false, fs: { strict: false } },
    optimizeDeps: { noDiscovery: true },
    plugins: [...plugins, routeServerExportsPlugin()],
  })

  return server
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'route-exports-')))
  write('src/routes/members.ts', PAGE)
  write('src/routes/members.server.ts', PAGE)
  write('src/other/members.ts', PAGE)
  write('src/gate.ts', "export const gate = (n: number) => { console.log('GATE_CODE', n) }")
  write('src/title.ts', "export const title = 'TITLE_CODE'")
})

afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(root, { recursive: true, force: true })
})

const clientCode = async (vite: ViteDevServer, url: string) =>
  (await vite.environments.client.transformRequest(url))?.code ?? ''

const serverCode = async (vite: ViteDevServer, url: string) =>
  (await vite.environments.ssr.transformRequest(url))?.code ?? ''

describe('in the dev server', () => {
  it('the browser gets the page without its gate, the server the whole file', async () => {
    const vite = await serve()
    const browser = await clientCode(vite, '/src/routes/members.ts')
    expect(browser).toContain('title')
    expect(browser).not.toMatch(/middleware|gate/)
    expect(await serverCode(vite, '/src/routes/members.ts')).toMatch(/middleware/)
  })

  it('leaves files that are not routes as they are', async () => {
    const vite = await serve()
    expect(await clientCode(vite, '/src/other/members.ts')).toContain('middleware')
    expect(await clientCode(vite, '/src/routes/members.server.ts')).toContain('middleware')
  })

  it('runs before the other plugins, which may add to the file', async () => {
    const seen: string[] = []
    const vite = await serve([
      {
        name: 'other',
        enforce: 'pre',
        transform(code, id) {
          if (id.endsWith('/routes/members.ts')) seen.push(code)
        },
      },
    ])
    await clientCode(vite, '/src/routes/members.ts')
    expect(seen).toHaveLength(1)
    expect(seen[0]).not.toContain('middleware')
  })

  it('the browser does not follow the gate: an edit of its module is none of the page', async () => {
    const vite = await serve()
    await clientCode(vite, '/src/routes/members.ts')
    const { moduleGraph } = vite.environments.client
    const imported = [...(moduleGraph.getModuleById(join(root, 'src/routes/members.ts'))?.importedModules ?? [])]
    expect(imported.map((module) => module.url)).toEqual(['/src/title.ts'])
  })

  it('finds the routes when their folder is a link', async () => {
    write('app/index.ts', '')
    mkdirSync(join(root, 'app/src'))
    symlinkSync(join(root, 'src/routes'), join(root, 'app/src/routes'))
    const vite = await serve([], join(root, 'app'))
    expect(await clientCode(vite, '/src/routes/members.ts')).toContain('Page')
    expect(await clientCode(vite, '/src/routes/members.ts')).not.toContain('middleware')
  })

  it('leaves the file whole in a test runner', async () => {
    const vite = await serve([{ name: 'vitest' }])
    expect(await clientCode(vite, '/src/routes/members.ts')).toContain('middleware')
  })
})

describe('in a build', () => {
  const output = async (ssr: boolean): Promise<string> => {
    const result = await build({
      cacheDir: testCacheDir(),
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [routeServerExportsPlugin()],
      build: {
        write: false,
        minify: false,
        ssr,
        rolldownOptions: { input: join(root, 'src/routes/members.ts'), preserveEntrySignatures: 'strict' },
      },
    })
    const chunks = (Array.isArray(result) ? result : [result]).flatMap((one) => ('output' in one ? one.output : []))

    return chunks.map((chunk) => (chunk.type === 'chunk' ? chunk.code : '')).join('\n')
  }

  it('the browser gets no code of the gate, though making it has side effects', async () => {
    const browser = await output(false)
    expect(browser).toContain('TITLE_CODE')
    expect(browser).not.toMatch(/GATE_CODE|middleware/)
    expect(await output(true)).toMatch(/GATE_CODE/)
  })
})
