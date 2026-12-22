// @vitest-environment node
// A socket the relay dropped is not served any more, not even the frames that
// had already been read. Counts the relay's encodings of the document.
import { afterEach, expect, it, vi } from 'vitest'
import { WebSocket as WsClient } from 'ws'
import * as Y from 'yjs'
import { MSG_STATE_VECTOR, MSG_UPDATE, encodeSyncMessage } from '../crdt/ws-protocol'
import { type SyncServer, createSyncServer } from '../server'
import { waitFor } from './ws-wait'

vi.mock('yjs', async (original) => {
  const yjs = await original<typeof import('yjs')>()

  return { ...yjs, encodeStateAsUpdate: vi.fn(yjs.encodeStateAsUpdate) }
})

let server: SyncServer | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await server?.close()
  server = undefined
})

it('answers none of the frames that follow the one a client was dropped at', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  server = await createSyncServer({ host: '127.0.0.1', port: 0, authorize: () => true, maxBufferedBytes: 1024 })
  const socket = new WsClient(`ws://127.0.0.1:${server.port}/notes`)
  let gone = false
  socket.on('close', () => {
    gone = true
  })
  socket.on('error', () => {})
  await new Promise((resolve) => socket.once('open', resolve))
  const doc = new Y.Doc()
  // More than the network keeps for a client that does not read.
  doc.getText('t').insert(0, 'x'.repeat(8 * 1024 * 1024))
  const update = encodeSyncMessage(MSG_UPDATE, Y.encodeStateAsUpdate(doc))
  const encoded = vi.mocked(Y.encodeStateAsUpdate)
  encoded.mockClear()
  socket.pause()
  socket.send(update)
  const ask = encodeSyncMessage(MSG_STATE_VECTOR, Y.encodeStateVector(new Y.Doc()))
  for (let i = 0; i < 500; i++) socket.send(ask)
  await waitFor('the relay to answer', () => encoded.mock.calls.length > 0)
  await waitFor('the room to be empty', () => server!.rooms === 0)
  await new Promise((r) => setTimeout(r, 200))
  expect(encoded.mock.calls.length).toBeLessThan(10)
  socket.resume()
  await waitFor('the client to be gone', () => gone)
})
