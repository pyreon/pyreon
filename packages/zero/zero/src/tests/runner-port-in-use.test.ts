// @vitest-environment node
/**
 * The servers of a build on a port that another program uses: the process says
 * so and ends with code 1, also when the app would keep it alive. A process that
 * says nothing and stays fails here by the 10 s in which a runner has to start.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { type AddressInfo, createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bunAdapter } from '../adapters/bun'
import { nodeAdapter } from '../adapters/node'
import type { Adapter } from '../types'
import { raw, startRunner, which } from './runner-harness'

/** An app that keeps the process alive. `/server-error` stands for an error of the server later on. */
const APP = `
import { Server } from 'node:net'

const { listen } = Server.prototype
let server
Server.prototype.listen = function (...args) {
  server = this
  return listen.apply(this, args)
}
setInterval(() => {}, 1000)
export default async (request) => {
  if (new URL(request.url).pathname === '/server-error') setTimeout(() => server.emit('error', new Error('a later one')), 50)
  return new Response('the answer')
}
`

let root = ''
let other: Server

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zero-port-'))
  other = createServer((socket) => socket.destroy())
  await new Promise<void>((done) => other.listen(0, done))
})

afterEach(async () => {
  await new Promise((done) => other.close(done))
  await rm(root, { recursive: true, force: true })
})

async function build(adapter: Adapter): Promise<string> {
  const dirs = { clientOutDir: join(root, 'client'), server: join(root, 'server'), outDir: join(root, 'out') }
  for (const dir of Object.values(dirs)) await mkdir(dir)
  const serverEntry = join(dirs.server, 'entry-server.js')
  await writeFile(join(dirs.clientOutDir, 'index.html'), '<html></html>')
  await writeFile(serverEntry, APP)
  await adapter.build({ kind: 'ssr', serverEntry, clientOutDir: dirs.clientOutDir, outDir: dirs.outDir, projectRoot: root, config: {} })

  return dirs.outDir
}

const node = which('node')

describe.each([
  { name: 'node', bin: node, adapter: nodeAdapter(), entry: 'index.js', args: [], says: /\[Pyreon\] The server cannot listen on port PORT\. Another program uses it\. Stop that program, or set PORT to a free port\./ },
  { name: 'bun', bin: which('bun'), adapter: bunAdapter(), entry: 'index.ts', args: ['--no-install'], says: /Is port PORT in use\?/ },
])('$name runner', ({ bin, adapter, entry, args, says }) => {
  it.skipIf(bin === null)('a port in use: the server names it and ends with code 1', { timeout: 20_000 }, async () => {
    const outDir = await build(adapter)
    const port = String((other.address() as AddressInfo).port)
    const failure = await startRunner(bin as string, [...args, join(outDir, entry)], { PORT: port }).then(
      () => 'it started',
      (error: Error) => error.message,
    )
    expect(failure).toContain('runner exited (1) before listening')
    expect(failure).toContain('EADDRINUSE')
    expect(failure).toMatch(new RegExp(says.source.replace('PORT', port)))
  })
})

it.skipIf(node === null)('node: an error of the server that comes later is not said to be about the port', { timeout: 20_000 }, async () => {
  const { port, log, stop } = await startRunner(node as string, [join(await build(nodeAdapter()), 'index.js')])
  try {
    expect((await raw(port, '/server-error')).status).toBe(200)
    await vi.waitFor(() => expect(raw(port, '/')).rejects.toThrow('ECONNREFUSED'), { timeout: 5000 })
    expect(log()).toContain('a later one')
    expect(log()).not.toContain('cannot listen on port')
  } finally {
    await stop()
  }
})
