import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { materialize, stageClientThenServer, stagePrerenderedPaths } from '../adapters/stage'

// Real-fs tests for the adapter staging primitive. The bug this guards
// (Bug A — "SSR/ISR unrunnable") is a copy-into-self EINVAL that fires ONLY
// when the destination is the same as, or a subdirectory of, the source —
// exactly the shape the zero SSR plugin passes (clientOutDir === outDir, with
// the server bundle already at outDir/server). The pre-existing adapter tests
// used a client dir DISTINCT from outDir and so never exercised it.

const TMP = join(import.meta.dirname ?? __dirname, '..', '..', '.test-stage-output')

beforeEach(async () => {
  await rm(TMP, { recursive: true, force: true })
  await mkdir(TMP, { recursive: true })
})
afterEach(async () => {
  await rm(TMP, { recursive: true, force: true })
})

describe('materialize', () => {
  it('no-ops when src and dest are the same directory', async () => {
    const dir = join(TMP, 'same')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'index.html'), '<html></html>')
    // Must NOT throw (raw `cp(dir, dir)` throws ERR_FS_CP_EINVAL).
    await materialize(dir, dir)
    expect(existsSync(join(dir, 'index.html'))).toBe(true)
    // No phantom nesting created.
    expect(existsSync(join(dir, 'same'))).toBe(false)
  })

  it('COPIES entries into a subdirectory when dest is inside src (no copy-into-self, originals preserved)', async () => {
    // The canonical Bug A shape: src = dist (= outDir), dest = dist/client,
    // with a dist/server subdir that must be preserved.
    const dist = join(TMP, 'dist')
    await mkdir(join(dist, 'assets'), { recursive: true })
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<html></html>')
    await writeFile(join(dist, 'assets', 'app.js'), 'console.log(1)')
    await writeFile(join(dist, 'server', 'entry-server.js'), 'export default () => {}')

    // Raw `cp(dist, dist/client, { recursive: true })` would throw EINVAL.
    await materialize(dist, join(dist, 'client'), { preserve: ['server'] })

    // Client files materialized under client/.
    expect(existsSync(join(dist, 'client', 'index.html'))).toBe(true)
    expect(existsSync(join(dist, 'client', 'assets', 'app.js'))).toBe(true)
    // Originals PRESERVED (copied, not moved) — outDir stays a valid flat
    // layout for `vite preview` / other tooling.
    expect(existsSync(join(dist, 'index.html'))).toBe(true)
    expect(existsSync(join(dist, 'assets', 'app.js'))).toBe(true)
    // Preserved server subdir untouched + NOT nested inside client/.
    expect(existsSync(join(dist, 'server', 'entry-server.js'))).toBe(true)
    expect(existsSync(join(dist, 'client', 'server'))).toBe(false)
  })

  it('preserves scaffold entries listed in `preserve`', async () => {
    const dist = join(TMP, 'dist2')
    await mkdir(dist, { recursive: true })
    await writeFile(join(dist, 'index.html'), 'x')
    await writeFile(join(dist, 'index.js'), 'server')
    await writeFile(join(dist, 'package.json'), '{}')
    await mkdir(join(dist, 'server'), { recursive: true })

    await materialize(dist, join(dist, 'client'), {
      preserve: ['server', 'index.js', 'package.json'],
    })

    expect(existsSync(join(dist, 'client', 'index.html'))).toBe(true)
    // Scaffold files stay at the root, not swept into client/.
    expect(existsSync(join(dist, 'index.js'))).toBe(true)
    expect(existsSync(join(dist, 'package.json'))).toBe(true)
    expect(existsSync(join(dist, 'client', 'index.js'))).toBe(false)
  })

  it('recursively copies when src and dest are disjoint', async () => {
    const src = join(TMP, 'src')
    const dest = join(TMP, 'dest', 'nested')
    await mkdir(join(src, 'sub'), { recursive: true })
    await writeFile(join(src, 'a.txt'), 'a')
    await writeFile(join(src, 'sub', 'b.txt'), 'b')

    await materialize(src, dest)

    // Copied (source preserved).
    expect(await readFile(join(dest, 'a.txt'), 'utf8')).toBe('a')
    expect(await readFile(join(dest, 'sub', 'b.txt'), 'utf8')).toBe('b')
    expect(existsSync(join(src, 'a.txt'))).toBe(true)
  })

  it('copies into a DEEP nested dest (vercel .vercel/output/static shape)', async () => {
    const dist = join(TMP, 'dist3')
    await mkdir(join(dist, 'assets'), { recursive: true })
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(join(dist, 'index.html'), 'x')
    await writeFile(join(dist, 'assets', 'a.js'), 'a')

    const staticDir = join(dist, '.vercel', 'output', 'static')
    await materialize(dist, staticDir, { preserve: ['server'] })

    expect(existsSync(join(staticDir, 'index.html'))).toBe(true)
    expect(existsSync(join(staticDir, 'assets', 'a.js'))).toBe(true)
    // `.vercel` (dest top segment) is auto-skipped — not moved into itself.
    const distEntries = await readdir(dist)
    expect(distEntries).toContain('.vercel')
    expect(distEntries).toContain('server')
    // Client assets PRESERVED at the root (copied, not moved) so the flat
    // outDir still serves under `vite preview`.
    expect(distEntries).toContain('index.html')
  })
})

describe('stageClientThenServer', () => {
  it('stages client + server, AUTO-preserving the server segment (no hand-maintained preserve)', async () => {
    // The zero SSR-plugin shape: clientOutDir === outDir, server bundle at
    // outDir/server, client dest a subdir (node/bun shape).
    const dist = join(TMP, 'deploy')
    await mkdir(join(dist, 'assets'), { recursive: true })
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<html></html>')
    await writeFile(join(dist, 'assets', 'app.js'), 'x')
    await writeFile(join(dist, 'server', 'entry-server.js'), 'export default () => {}')

    await stageClientThenServer(
      { clientOutDir: dist, serverEntry: join(dist, 'server', 'entry-server.js') },
      { clientDest: join(dist, 'client'), serverDest: join(dist, 'server') },
    )

    // Client materialized into client/.
    expect(existsSync(join(dist, 'client', 'index.html'))).toBe(true)
    expect(existsSync(join(dist, 'client', 'assets', 'app.js'))).toBe(true)
    // The server bundle was NOT swept into client/ — auto-preserved from the
    // serverEntry basename WITHOUT the caller listing 'server' in preserve.
    expect(existsSync(join(dist, 'client', 'server'))).toBe(false)
    // Server stays in place (same-dir dest → no-op).
    expect(existsSync(join(dist, 'server', 'entry-server.js'))).toBe(true)
  })

  it('leaves the build-internal files out of the client, whose files are all served', async () => {
    const dist = join(TMP, 'internal')
    await mkdir(join(dist, '.vite'), { recursive: true })
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<html></html>')
    await writeFile(join(dist, '.vite', 'manifest.json'), '{}')
    await writeFile(join(dist, '_pyreon-ssg-paths.json'), '{"paths":["/"]}')
    await writeFile(join(dist, 'server', 'entry-server.js'), 'export default () => {}')

    await stageClientThenServer(
      { clientOutDir: dist, serverEntry: join(dist, 'server', 'entry-server.js') },
      { clientDest: join(dist, 'client'), serverDest: join(dist, 'server') },
    )

    expect(await readdir(join(dist, 'client'))).toEqual(['index.html'])
    expect(existsSync(join(dist, '_pyreon-ssg-paths.json'))).toBe(true)
  })

  it('puts the list of prerendered paths beside the server, and removes an old one', async () => {
    const dist = join(TMP, 'paths')
    const list = join(dist, '_pyreon-ssg-paths.json')
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(list, '{"paths":["/"]}')
    await stagePrerenderedPaths(dist, join(dist, 'server'))
    expect(await readFile(join(dist, 'server', '_pyreon-ssg-paths.json'), 'utf8')).toBe('{"paths":["/"]}')

    await rm(list)
    await stagePrerenderedPaths(dist, join(dist, 'server'))
    expect(existsSync(join(dist, 'server', '_pyreon-ssg-paths.json'))).toBe(false)
  })

  it('copies the server bundle to a disjoint dest (vercel/netlify/cloudflare shape)', async () => {
    const dist = join(TMP, 'deploy2')
    await mkdir(join(dist, 'server'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<html></html>')
    await writeFile(join(dist, 'server', 'entry-server.js'), 'export default () => {}')

    await stageClientThenServer(
      { clientOutDir: dist, serverEntry: join(dist, 'server', 'entry-server.js') },
      { clientDest: join(dist, 'pub'), serverDest: join(dist, 'fn', '_server') },
    )

    expect(existsSync(join(dist, 'pub', 'index.html'))).toBe(true)
    expect(existsSync(join(dist, 'fn', '_server', 'entry-server.js'))).toBe(true)
    // Server not swept into the client dest.
    expect(existsSync(join(dist, 'pub', 'server'))).toBe(false)
  })
})
