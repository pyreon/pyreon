// @vitest-environment node
// `connectViaWebSocket(doc, url)` with a function for `url`: called for every
// attempt, so each one can carry a fresh token. Driven through a manual socket
// and fake timers, so "no socket was opened" is a fact and not a short wait.
import { resetScope } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { connectViaWebSocket, type WebSocketTransportOptions, type WebSocketTransportUrl } from '../crdt/yjs-ws-transport'
import { createSyncServer } from '../server'
import { TEST_TIMEOUT_MS, WSImpl, waitFor } from './ws-wait'

class ManualWS {
  static opened: ManualWS[] = []
  binaryType = ''
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null

  constructor(readonly url: string) {
    if (!/^wss?:/.test(url)) throw new SyntaxError(`invalid URL: ${url}`)
    ManualWS.opened.push(this)
  }

  send(): void {}

  close(): void {
    this.readyState = 3
  }

  /** The server accepts the connection. */
  accept(): void {
    this.readyState = 1
    this.onopen?.()
  }

  /** The connection ends. */
  drop(code = 1006): void {
    this.readyState = 3
    this.onclose?.({ code })
  }
}

const urls = (): string[] => ManualWS.opened.map((socket) => socket.url)
const last = (): ManualWS => ManualWS.opened.at(-1) as ManualWS
const warn = vi.spyOn(console, 'warn')
const cleanups: (() => void)[] = []

function connect(url: WebSocketTransportUrl, options: WebSocketTransportOptions = {}) {
  const doc = createYjsDoc()
  const transport = connectViaWebSocket(doc, url, {
    WebSocketImpl: ManualWS as unknown as new (url: string) => WebSocket,
    ...options,
  })
  cleanups.push(() => {
    transport.disconnect()
    doc.dispose()
  })

  return transport
}

describe('a function as the URL', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    ManualWS.opened = []
    warn.mockReset().mockImplementation(() => {})
  })
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.useRealTimers()
  })

  it.each([
    ['a string', (n: number) => `ws://relay/room?token=${n}`],
    ['a promise', async (n: number) => `ws://relay/room?token=${n}`],
  ])('is called for every attempt (it returns %s)', async (_what, make) => {
    let calls = 0
    connect(() => make(++calls))
    await vi.advanceTimersByTimeAsync(0)
    expect(urls()).toEqual(['ws://relay/room?token=1'])
    last().accept()
    last().drop()
    await vi.advanceTimersByTimeAsync(200)
    expect(urls()).toEqual(['ws://relay/room?token=1', 'ws://relay/room?token=2'])
    expect(calls).toBe(2)
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('token endpoint is down'))],
    [
      'throws',
      () => {
        throw new Error('no session')
      },
    ],
    ['returns no WebSocket URL', () => 'the login page'],
  ])('is a failed attempt when it %s: retried with a growing delay, warned about once', async (_what, fail) => {
    let failing = true
    const url = vi.fn((): string | Promise<string> => (failing ? fail() : 'ws://relay/room'))
    const onDisconnect = vi.fn()
    connect(url, { onDisconnect })
    await vi.advanceTimersByTimeAsync(0)
    expect([url.mock.calls.length, onDisconnect.mock.calls.length]).toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(199)
    expect(url).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(url).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(399)
    expect(url).toHaveBeenCalledTimes(2)
    expect(ManualWS.opened).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] connectViaWebSocket: the `url` function gave no URL/)

    failing = false
    await vi.advanceTimersByTimeAsync(1)
    expect(urls()).toEqual(['ws://relay/room'])
    // The next failure is news again. The delay keeps growing: nothing synced.
    last().accept()
    failing = true
    last().drop()
    await vi.advanceTimersByTimeAsync(799)
    expect(warn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('opens no socket when disconnect() came first, whether the call then resolves or rejects', async () => {
    for (const settle of ['resolve', 'reject'] as const) {
      const pending = Promise.withResolvers<string>()
      const onDisconnect = vi.fn()
      const transport = connect(() => pending.promise, { onDisconnect })
      await vi.advanceTimersByTimeAsync(0)
      transport.disconnect()
      if (settle === 'resolve') pending.resolve('ws://relay/room')
      else pending.reject(new Error('aborted'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(ManualWS.opened).toEqual([])
      expect(onDisconnect).not.toHaveBeenCalled()
    }
    expect(warn).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('opens no socket for a user who signed out while the token was on its way', async () => {
    const pending = Promise.withResolvers<string>()
    const transport = connect(() => pending.promise)
    const synced = transport.whenSynced().catch((err: Error) => err.message)
    await vi.advanceTimersByTimeAsync(0)
    await resetScope('user')
    pending.resolve('ws://relay/room?token=of-the-last-user')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ManualWS.opened).toEqual([])
    expect(await synced).toContain('disconnected before it synced')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a refusal by the relay (4401) stays final', async () => {
    const url = vi.fn(() => 'ws://relay/room?token=stale')
    const transport = connect(url)
    await vi.advanceTimersByTimeAsync(0)
    last().drop(4401)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(url).toHaveBeenCalledTimes(1)
    await expect(transport.whenSynced()).rejects.toThrow('refused the connection')
  })
})

describe('without reconnect, a transport whose one attempt is over', () => {
  beforeEach(() => {
    ManualWS.opened = []
    warn.mockReset().mockImplementation(() => {})
  })
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
  })

  it('rejects whenSynced(), before and after', async () => {
    const byUrl = connect(() => Promise.reject(new Error('down')), { reconnect: false })
    await expect(byUrl.whenSynced()).rejects.toThrow('`reconnect` is off')
    await expect(byUrl.whenSynced()).rejects.toThrow('`reconnect` is off')
    const bySocket = connect('ws://relay/room', { reconnect: false })
    const waiting = bySocket.whenSynced()
    last().drop()
    await expect(waiting).rejects.toThrow('`reconnect` is off')
  })
})

it('a one-time token opens the room on every connection', { timeout: TEST_TIMEOUT_MS }, async () => {
  const valid = new Set<string>()
  let issued = 0
  const server = await createSyncServer({ port: 0, host: '127.0.0.1', authorize: ({ token }) => token !== null && valid.delete(token) })
  const doc = createYjsDoc()
  const sockets: WebSocket[] = []
  class Recorded extends (WSImpl as unknown as { new (url: string): WebSocket }) {
    constructor(url: string) {
      super(url)
      sockets.push(this)
    }
  }
  const transport = connectViaWebSocket(
    doc,
    async () => {
      const token = `t${++issued}`
      valid.add(token)

      return `ws://127.0.0.1:${server.port}/room?token=${token}`
    },
    { WebSocketImpl: Recorded },
  )
  try {
    await transport.whenSynced()
    sockets[0]!.close()
    await waitFor('the second connection', () => sockets.length === 2 && transport.connected)
    await transport.whenSynced()
    expect(issued).toBe(2)
  } finally {
    transport.disconnect()
    doc.dispose()
    await server.close()
  }
})
