/**
 * A `?url` stylesheet gets the SAME file name in the server sub-build as in
 * the client build.
 *
 * Both builds emit the stylesheet and the server-rendered HTML links the URL
 * the sub-build computed, while only the client's file ships. The sub-build
 * runs `configFile: false` with `target: 'esnext'`, so before the outer
 * `cssTarget` / `cssMinify` were threaded in, modern CSS (nesting, `oklch()`)
 * was lowered differently, hashed differently, and every docs page linked a
 * stylesheet that 404'd (found by Lighthouse on #4897).
 *
 * Two REAL Vite builds (no stub) over one entry: the client build as Vite
 * resolves it by default, then `buildSsrBundle` with the settings the zero
 * plugins capture from that resolved config.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildSsrBundle } from '../ssr-build-shared'

const ENV_FLAG = '__ZERO_TEST_CSS_URL_MATCH__'

const CSS =
  '.a {\n  color: red;\n  & .b { inset: 0; color: oklch(70% 0.1 200); }\n}\n.c { margin: 0px 0px; }\n'

let root: string
let clientName: string | undefined
let serverName: string | undefined

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'zero-css-url-'))
  writeFileSync(join(root, 'sheet.css'), CSS)
  const entryPath = join(root, 'entry.js')
  writeFileSync(
    entryPath,
    "import href from './sheet.css?url'\nglobalThis.__href = href\nexport default href\n",
  )
  const { build, resolveConfig } = await import('vite')

  const client = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rollupOptions: { input: entryPath } },
  })
  const outputs = (Array.isArray(client) ? client : [client]).flatMap(
    (r) => (r as { output: { fileName: string }[] }).output,
  )
  clientName = outputs.map((o) => o.fileName).find((f) => /sheet-.*\.css$/.test(f))

  const resolved = await resolveConfig({ root, configFile: false, logLevel: 'silent' }, 'build')
  const outDir = join(root, 'server')
  await buildSsrBundle({
    root,
    entryPath,
    outDir,
    outputFilename: 'entry-server.js',
    envFlag: ENV_FLAG,
    userConfig: {},
    cssTarget: resolved.build.cssTarget,
    cssMinify: resolved.build.cssMinify,
  })
  const server = readFileSync(join(outDir, 'entry-server.js'), 'utf-8')
  serverName = server.match(/assets\/sheet-[\w-]+\.css/)?.[0]
}, 120_000)

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('buildSsrBundle — a ?url stylesheet matches the client build', () => {
  it('both builds emitted a hashed stylesheet', () => {
    expect(clientName).toMatch(/^assets\/sheet-[\w-]+\.css$/)
    expect(serverName).toBeDefined()
  })

  it('the server bundle links the file the client build wrote', () => {
    expect(serverName).toBe(clientName)
  })
})
