// @vitest-environment node
// Who may join a relay has to be written down: a function, or `'everyone'`.
import { afterEach, expect, it, vi } from 'vitest'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { connectViaWebSocket } from '../crdt/yjs-ws-transport'
import { createSyncServer, type SyncServer, type SyncServerOptions } from '../server'
import { TEST_TIMEOUT_MS, WSImpl } from './ws-wait'

let server: SyncServer | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it.each([
  ['left out', {}],
  ['undefined', { authorize: undefined }],
  ['true', { authorize: true }],
  ['another string', { authorize: 'all' }],
])('does not start when `authorize` is %s, and names both ways to say it', async (_what, options) => {
  for (const env of ['development', 'production']) {
    vi.stubEnv('NODE_ENV', env)
    const started = createSyncServer({ port: 0, host: '127.0.0.1', ...options } as unknown as SyncServerOptions)
    await expect(started).rejects.toThrow(/^\[Pyreon\] createSyncServer: `authorize` is missing[^]*`authorize: \(\{ room, token, req \}\) => …`[^]*`authorize: 'everyone'`/)
  }
})

it("`authorize: 'everyone'` lets a client without a token join, and says nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  server = await createSyncServer({ port: 0, host: '127.0.0.1', authorize: 'everyone' })
  const doc = createYjsDoc()
  const transport = connectViaWebSocket(doc, `ws://127.0.0.1:${server.port}/room`, { reconnect: false, WebSocketImpl: WSImpl })
  try {
    await transport.whenSynced()
    expect(server.rooms).toBe(1)
    expect(warn).not.toHaveBeenCalled()
  } finally {
    transport.disconnect()
    doc.dispose()
  }
})
