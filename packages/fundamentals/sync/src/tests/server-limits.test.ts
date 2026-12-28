// @vitest-environment node
// What the relay keeps in memory for one client, and whose errors are whose,
// against a REAL `ws` relay over loopback sockets.
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, Server as NetServer, connect } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket as WsClient } from 'ws'
import * as Y from 'yjs'
import { MSG_STATE_VECTOR, MSG_UPDATE, decodeSyncMessage, encodeSyncMessage } from '../crdt/ws-protocol'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { connectViaWebSocket } from '../crdt/yjs-ws-transport'
import { type SyncServer, type SyncServerOptions, createSyncServer } from '../server'
import { upgrade } from './raw-upgrade'
import { TEST_TIMEOUT_MS, WSImpl, waitFor } from './ws-wait'

const MIB = 1024 * 1024
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('sync relay — limits', { timeout: TEST_TIMEOUT_MS }, () => {
  let server: SyncServer | undefined
  const cleanups: (() => void)[] = []
  const start = async (options: Partial<SyncServerOptions> = {}): Promise<number> => {
    server = await createSyncServer({ host: '127.0.0.1', port: 0, heartbeatIntervalMs: 0, authorize: () => true, ...options })

    return server.port
  }
  /** A client that keeps the room's document. */
  const join = async (port: number): Promise<{ socket: WsClient; text: () => string; closed: () => number | null }> => {
    const socket = new WsClient(`ws://127.0.0.1:${port}/notes`)
    const doc = new Y.Doc()
    let code: number | null = null
    let synced = false
    socket.on('open', () => socket.send(encodeSyncMessage(MSG_STATE_VECTOR, Y.encodeStateVector(doc))))
    socket.on('message', (data: Buffer) => {
      const { type, payload } = decodeSyncMessage(data)
      if (type !== MSG_UPDATE) return
      Y.applyUpdate(doc, payload)
      synced = true
    })
    socket.on('close', (c) => {
      code = c
    })
    socket.on('error', () => {})
    cleanups.push(() => socket.terminate())
    await waitFor('the client to sync', () => synced)

    return { socket, text: () => doc.getText('t').toString(), closed: () => code }
  }
  /** Update frames that append `count` chunks of `size` characters each. */
  const edits = (count: number, size: number): Uint8Array<ArrayBuffer>[] => {
    const frames: Uint8Array<ArrayBuffer>[] = []
    const doc = new Y.Doc()
    doc.on('update', (update: Uint8Array) => frames.push(encodeSyncMessage(MSG_UPDATE, update)))
    const text = doc.getText('t')
    for (let i = 0; i < count; i++) text.insert(text.length, 'x'.repeat(size))

    return frames
  }
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.restoreAllMocks()
    await server?.close()
    server = undefined
  })

  it('reads nothing from a client until `authorize` has answered, then everything it sent', async () => {
    let read = -1
    let answer = (_: boolean): void => {}
    const port = await start({
      authorizeTimeoutMs: 0,
      // All of it reaches the reader at once. This test is not about a reader that falls behind.
      maxBufferedBytes: 64 * MIB,
      authorize: async ({ token, req }) => {
        if (token !== 'waits') return true
        const access = await new Promise<boolean>((resolve) => {
          answer = resolve
        })
        read = req.socket.bytesRead

        return access
      },
    })
    const socket = new WsClient(`ws://127.0.0.1:${port}/notes?token=waits`)
    cleanups.push(() => socket.terminate())
    await new Promise((resolve) => socket.once('open', resolve))
    const frames = [...edits(20, MIB), ...edits(400, 1)]
    for (const frame of frames) socket.send(frame)
    await sleep(200)
    expect(server!.rooms).toBe(0)
    answer(true)
    const reader = await join(port)
    await waitFor('everything to arrive', () => reader.text().length === 20 * MIB + 400, {
      describe: () => `${reader.text().length} characters, closed with ${reader.closed()}`,
    })
    expect(read).toBeGreaterThanOrEqual(0)
    expect(read).toBeLessThan(MIB)
  })

  it('drops a refused client that does not finish the closing handshake', async () => {
    const port = await start({ authorize: () => false })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const socket = connect(port, '127.0.0.1')
    let gone = false
    let answered = false
    socket.on('data', () => {
      answered = true
    })
    socket.on('close', () => {
      gone = true
    })
    socket.on('error', () => {})
    socket.write(
      'GET /notes HTTP/1.1\r\nHost: relay.example\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n'
      + 'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
    )
    const grace = () => timers.mock.calls.find(([, ms]) => ms === 5000)
    await waitFor('the refusal', () => answered && grace() !== undefined)
    expect(gone).toBe(false)
    ;(grace()![0] as () => void)()
    await waitFor('the socket to be dropped', () => gone)
  })

  it('stops reading a refused client that goes on sending, which still gets the code', async () => {
    let bytes = (): number => 0
    const port = await start({
      authorize: async ({ req }) => {
        bytes = () => req.socket.bytesRead
        await sleep(100)

        return false
      },
    })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const socket = new WsClient(`ws://127.0.0.1:${port}/notes`)
    let code: number | undefined
    socket.on('close', (c) => {
      code = c
    })
    socket.on('error', () => {})
    await new Promise((resolve) => socket.once('open', resolve))
    // One frame, so nothing but the bytes shows that it is on its way.
    socket.send(new Uint8Array(40 * MIB))
    await waitFor('the refusal', () => timers.mock.calls.some(([, ms]) => ms === 5000))
    await waitFor('the client to send', () => bytes() > MIB)
    await sleep(300)
    expect(bytes()).toBeLessThan(3 * MIB)
    ;(timers.mock.calls.find(([, ms]) => ms === 5000)![0] as () => void)()
    await waitFor('the client to be closed', () => code !== undefined)
    expect(code).toBe(4401)
  })

  it.each([0, Number.POSITIVE_INFINITY, 2 ** 31])('waits for `authorize` as long as it takes with authorizeTimeoutMs: %s', async (authorizeTimeoutMs) => {
    const port = await start({ authorizeTimeoutMs, authorize: () => sleep(100).then(() => true) })
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it.each([
    [Number.NaN, 'is NaN'],
    [-1, 'is -1'],
    ['5000', 'is a string'],
  ])('does not start with authorizeTimeoutMs: %s', async (value, said) => {
    await expect(start({ authorizeTimeoutMs: value as number })).rejects.toThrow(`[Pyreon] createSyncServer: \`authorizeTimeoutMs\` ${said}.`)
  })

  it('says nothing about a client that left before `authorize` took too long', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let asked = false
    const port = await start({
      authorizeTimeoutMs: 150,
      authorize: () => {
        asked = true

        return new Promise(() => {})
      },
    })
    const socket = new WsClient(`ws://127.0.0.1:${port}/notes`)
    socket.on('error', () => {})
    await waitFor('the question', () => asked)
    socket.terminate()
    await sleep(300)
    expect(error).not.toHaveBeenCalled()
  })

  it('close() does not wait for an `authorize` that has not answered', async () => {
    const port = await start({ authorizeTimeoutMs: 0, authorize: () => new Promise(() => {}) })
    const socket = new WsClient(`ws://127.0.0.1:${port}/notes`)
    let code: number | undefined
    socket.on('close', (c) => {
      code = c
    })
    await new Promise((resolve) => socket.once('open', resolve))
    await server!.close()
    server = undefined
    await waitFor('the client to be closed', () => code !== undefined)
  })

  it('the heartbeat leaves a client alone while `authorize` is pending', async () => {
    const port = await start({
      heartbeatIntervalMs: 20,
      authorize: async () => {
        await sleep(200)

        return true
      },
    })
    const client = await join(port)
    await sleep(100)
    expect(client.closed()).toBeNull()
  })

  it('drops a client that reads slower than the room writes, and nobody else', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const port = await start({ maxBufferedBytes: MIB })
    const slow = await join(port)
    const reader = await join(port)
    const writer = await join(port)
    slow.socket.pause()
    const frames = edits(40, MIB / 2)
    for (const frame of frames) {
      writer.socket.send(frame)
      // Others read as fast as it is written.
      await sleep(5)
    }
    await waitFor('the reader to have everything', () => reader.text().length === 20 * MIB)
    expect(warn.mock.calls.filter(([message]) => String(message).includes('reads too slowly'))).toHaveLength(1)
    slow.socket.resume()
    await waitFor('the slow client to be gone', () => slow.closed() !== null)
    expect([slow.closed(), reader.closed(), writer.closed()]).toEqual([1006, null, null])
    // It starts from the current state when it comes back.
    expect((await join(port)).text().length).toBe(20 * MIB)
  })

  it('a client that is still loading a large document keeps receiving edits', async () => {
    const port = await start({ maxBufferedBytes: 64 * 1024 })
    const writer = await join(port)
    const [document, ...more] = edits(1, 12 * MIB).concat(edits(20, 100))
    writer.socket.send(document!)
    const probe = await join(port)
    await waitFor('the document', () => probe.text().length === 12 * MIB)

    const socket = new WsClient(`ws://127.0.0.1:${port}/notes`)
    cleanups.push(() => socket.terminate())
    await new Promise((resolve) => socket.once('open', resolve))
    socket.pause()
    socket.send(encodeSyncMessage(MSG_STATE_VECTOR, Y.encodeStateVector(new Y.Doc())))
    await sleep(200)
    for (const frame of more) writer.socket.send(frame)
    await waitFor('the edits', () => probe.text().length === 12 * MIB + 2000)
    const doc = new Y.Doc()
    socket.on('message', (data: Buffer) => {
      const { type, payload } = decodeSyncMessage(data)
      if (type === MSG_UPDATE) Y.applyUpdate(doc, payload)
    })
    socket.resume()
    await waitFor('the loading client to have everything', () => doc.getText('t').length === 12 * MIB + 2000)
  })

  it('refuses a frame over 16 MiB unless `maxPayload` allows it, and the client says why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const connected = (port: number) => {
      const doc = createYjsDoc()
      doc.yDoc.getText('t').insert(0, 'x'.repeat(17 * MIB))
      const transport = connectViaWebSocket(doc, `ws://127.0.0.1:${port}/notes`, { reconnect: false, WebSocketImpl: WSImpl })
      cleanups.push(() => transport.disconnect())
    }
    connected(await start())
    await waitFor('the warning', () => warn.mock.calls.some(([message]) => String(message).includes('frame was too large (1009)')))
    expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] connectViaWebSocket: .*`maxPayload`/)
    await server!.close()

    const port = await start({ maxPayload: 32 * MIB })
    connected(port)
    const reader = await join(port)
    await waitFor('the document', () => reader.text().length === 17 * MIB)
  })

  it.each([
    ['true', () => true, 'joined', null],
    ['false', () => false, 4403, null],
    ['nothing', () => undefined, 4403, 'a value of type undefined'],
    ['a truthy value', () => 'https://app.example', 4403, 'a value of type string'],
    ['a promise of true', async () => true, 4403, 'a promise'],
    ['a promise that rejects', () => Promise.reject(new Error('lookup failed')), 4403, 'a promise'],
  ])('`allowedOrigins` returning %s', async (_what, allowedOrigins, outcome, said) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const port = await start({ allowedOrigins: allowedOrigins as unknown as (origin: string) => boolean })
    expect(await upgrade(port, '/notes', ['Origin: https://app.example'])).toBe(outcome)
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual(
      said === null ? [] : [expect.stringMatching(new RegExp(`^\\[Pyreon\\] sync relay: \`allowedOrigins\` returned ${said} .*decide in \`authorize\``))],
    )
  })

  it("leaves an attached server's errors to the app", async () => {
    const taken = createHttpServer()
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve))
    const http = createHttpServer()
    cleanups.push(() => void taken.close())
    server = await createSyncServer({ server: http, authorize: () => true })
    // With a listener of the relay's here, an app without one would never hear of it.
    expect(http.listenerCount('error')).toBe(0)
    const errors: unknown[] = []
    http.on('error', (err) => errors.push(err))
    http.listen((taken.address() as AddressInfo).port, '127.0.0.1')
    await waitFor("the app's handler", () => errors.length === 1)
    expect(errors).toEqual([expect.objectContaining({ code: 'EADDRINUSE' })])
    // The app picks another port, and the relay is there.
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
    expect(await upgrade(server.port, '/notes')).toBe('joined')
    await server.close()
    expect(http.listenerCount('upgrade')).toBe(0)
    http.close()
    server = undefined
  })

  it('keeps running, and says so, when its own listener reports an error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const listen = vi.spyOn(NetServer.prototype, 'listen')
    const port = await start()
    const listener = listen.mock.contexts[0] as NetServer
    for (let i = 0; i < 2; i++) listener.emit('error', Object.assign(new Error('accept EMFILE'), { code: 'EMFILE' }))
    expect(error).toHaveBeenCalledTimes(2)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] sync relay: the server reported an error'), expect.any(Error))
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it('rejects when its port is taken', async () => {
    const port = await start()
    await expect(createSyncServer({ host: '127.0.0.1', port, authorize: () => true })).rejects.toMatchObject({ code: 'EADDRINUSE' })
  })
})
