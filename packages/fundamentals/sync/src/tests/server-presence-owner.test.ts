// @vitest-environment node
// The relay checks the owner of every entry in a presence update, against a
// REAL `ws` relay: an update is applied as a whole or not at all.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket as WsClient } from 'ws'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { MSG_AWARENESS, decodeSyncMessage, encodeSyncMessage } from '../crdt/ws-protocol'
import { type SyncServer, createSyncServer } from '../server'
import { TEST_TIMEOUT_MS, waitFor } from './ws-wait'

type Entry = [clientId: number, name: string]

/** One presence frame with these entries, in this order. */
function presence(entries: Entry[], clock = 1): Uint8Array<ArrayBuffer> {
  const awareness = new Awareness(new Y.Doc())
  for (const [id, name] of entries) {
    awareness.getStates().set(id, { name })
    awareness.meta.set(id, { clock, lastUpdated: 0 })
  }
  const frame = encodeSyncMessage(MSG_AWARENESS, encodeAwarenessUpdate(awareness, entries.map(([id]) => id)))
  awareness.destroy()

  return frame
}

describe.each(['write', 'read'] as const)("a presence update from a client with '%s' access", (access) => {
  let server: SyncServer | undefined
  const cleanups: (() => void)[] = []
  const join = async (token: string): Promise<{ socket: WsClient; seen: () => Record<number, string> }> => {
    const socket = new WsClient(`ws://127.0.0.1:${server!.port}/notes?token=${token}`)
    const awareness = new Awareness(new Y.Doc())
    let answered = false
    socket.on('message', (data: Buffer) => {
      answered = true
      const { type, payload } = decodeSyncMessage(data)
      if (type === MSG_AWARENESS) applyAwarenessUpdate(awareness, payload, 'relay')
    })
    cleanups.push(() => {
      socket.terminate()
      awareness.destroy()
    })
    await waitFor(`${token} to join`, () => answered)

    return {
      socket,
      seen: () => Object.fromEntries([...awareness.getStates()].filter(([id]) => id !== awareness.clientID).map(([id, s]) => [id, String(s.name)])),
    }
  }
  const start = async () => {
    server = await createSyncServer({
      host: '127.0.0.1',
      port: 0,
      heartbeatIntervalMs: 0,
      authorize: ({ token }) => (token === 'sender' ? access : true),
    })
    const observer = await join('observer')
    const peer = await join('peer')
    peer.socket.send(presence([[1, 'peer']]))
    await waitFor('the peer', () => observer.seen()[1] === 'peer')

    return { observer, peer, sender: await join('sender') }
  }
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.restoreAllMocks()
    await server?.close()
    server = undefined
  })

  it.each([
    [2, [[10, 'a'], [11, 'b']]],
    [3, [[10, 'a'], [11, 'b'.repeat(200)], [12, 'c']]],
  ] as [number, Entry[]][])('with %i entries of its own arrives', { timeout: TEST_TIMEOUT_MS }, async (_count, entries) => {
    const { observer, sender } = await start()
    sender.socket.send(presence(entries))
    await waitFor('the entries', () => observer.seen()[entries.at(-1)![0]] !== undefined)
    expect(observer.seen()).toEqual({ 1: 'peer', ...Object.fromEntries(entries) })
    // They are the sender's: it may change them, and they leave with it.
    sender.socket.send(presence(entries.map(([id]) => [id, 'changed']), 2))
    await waitFor('the change', () => observer.seen()[10] === 'changed')
    sender.socket.close()
    await waitFor('the sender to leave', () => observer.seen()[10] === undefined)
    expect(observer.seen()).toEqual({ 1: 'peer' })
  })

  it.each([
    ['first of two', [[1, 'x'], [10, 'a']]],
    ['second of two', [[10, 'a'], [1, 'x']]],
    ['first of three', [[1, 'x'], [10, 'a'], [11, 'b']]],
    ['second of three', [[10, 'a'], [1, 'x'], [11, 'b']]],
    ['third of three', [[10, 'a'], [11, 'b'.repeat(200)], [1, 'x']]],
  ] as [string, Entry[]][])("is dropped when another client's entry is the %s", { timeout: TEST_TIMEOUT_MS }, async (_where, entries) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { observer, sender } = await start()
    sender.socket.send(presence(entries, 5))
    // Frames are handled in order: once this one is there, the first was handled.
    sender.socket.send(presence([[99, 'after']]))
    await waitFor('the next update', () => observer.seen()[99] === 'after')
    expect(observer.seen()).toEqual({ 1: 'peer', 99: 'after' })
    sender.socket.close()
    await waitFor('the sender to leave', () => observer.seen()[99] === undefined)
    expect(observer.seen()).toEqual({ 1: 'peer' })
  })
})
