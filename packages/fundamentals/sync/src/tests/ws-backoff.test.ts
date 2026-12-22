// @vitest-environment node
// The delay before a reconnect grows with every attempt that did not sync, and
// starts over after one that did. A manual socket and fake timers.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { MSG_UPDATE, encodeSyncMessage } from '../crdt/ws-protocol'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { connectViaWebSocket } from '../crdt/yjs-ws-transport'

class ManualWS {
  static opened: ManualWS[] = []
  binaryType = ''
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null

  constructor() {
    ManualWS.opened.push(this)
  }

  send(): void {}

  close(): void {
    this.readyState = 3
  }

  open(): void {
    this.readyState = 1
    this.onopen?.()
  }

  sync(): void {
    this.onmessage?.({ data: encodeSyncMessage(MSG_UPDATE, Y.encodeStateAsUpdate(new Y.Doc())) })
  }

  end(code: number): void {
    this.readyState = 3
    this.onclose?.({ code })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  ManualWS.opened = []
})

afterEach(() => {
  vi.useRealTimers()
})

it('waits longer after each connection that was closed before it synced, or for a frame that was too large', () => {
  const doc = createYjsDoc()
  const transport = connectViaWebSocket(doc, 'ws://relay/room', { WebSocketImpl: ManualWS as unknown as new (url: string) => WebSocket })
  /** End the current connection, and return how long the next one took to start. */
  const delayAfter = (synced: boolean, code = 1013): number => {
    const count = ManualWS.opened.length
    const socket = ManualWS.opened[count - 1]!
    socket.open()
    if (synced) socket.sync()
    socket.end(code)
    let ms = 0
    while (ManualWS.opened.length === count && ms < 60_000) {
      vi.advanceTimersByTime(100)
      ms += 100
    }

    return ms
  }
  expect([delayAfter(false), delayAfter(false), delayAfter(false), delayAfter(true), delayAfter(false)]).toEqual([200, 400, 800, 200, 400])
  // 1009: the next connection sends the same frame, so a sync does not count.
  expect([delayAfter(true), delayAfter(true, 1009), delayAfter(true, 1009), delayAfter(true)]).toEqual([200, 400, 800, 200])
  for (let i = 0; i < 8; i++) delayAfter(false)
  expect(delayAfter(false), 'the cap').toBe(10_000)
  transport.disconnect()
  doc.destroy()
})
