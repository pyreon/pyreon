// @vitest-environment node
// One connection never decides the fate of the relay, against a REAL `ws`
// relay over loopback sockets: whatever an upgrade asks for, and whatever the
// app's own hooks do with it, that ONE connection gets an answer (it joins, or
// it is closed with a code) and the next client is served as usual.
import { connect } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket as WsClient } from 'ws'
import { MSG_UPDATE, encodeSyncMessage } from '../crdt/ws-protocol'
import { type SyncServer, type SyncServerOptions, createSyncServer } from '../server'
import { waitFor } from './ws-wait'

type Outcome = number | 'joined'

/**
 * Upgrade with `target` written into the request line as it is (the `ws` client
 * and `fetch` normalize a URL first) and report the relay's first frame: the
 * code of a close frame, or `'joined'` for document state.
 */
async function upgrade(port: number, target: string, headers: string[] = []): Promise<Outcome> {
  const socket = connect(port, '127.0.0.1')
  let bytes = Buffer.alloc(0)
  socket.on('data', (d: Buffer) => {
    bytes = Buffer.concat([bytes, d])
  })
  socket.on('error', () => {})
  socket.write(
    [
      `GET ${target} HTTP/1.1`,
      'Host: relay.example',
      'Connection: Upgrade',
      'Upgrade: websocket',
      'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      ...headers,
      '',
      '',
    ].join('\r\n'),
  )
  /** The first WebSocket frame after the handshake: `[opcode, payload]`. */
  const frame = (): [number, Buffer] | null => {
    const head = bytes.indexOf('\r\n\r\n')
    if (head === -1 || bytes.length < head + 6) return null
    return [bytes[head + 4]! & 0x0f, bytes.subarray(head + 6)]
  }
  try {
    await waitFor(`an answer to ${target}`, () => {
      const f = frame()
      return f !== null && (f[0] !== 8 || f[1].length >= 2)
    })
    const [opcode, payload] = frame()!

    return opcode === 8 ? payload.readUInt16BE(0) : 'joined'
  } finally {
    socket.destroy()
  }
}

describe('sync relay — a connection is answered on its own', () => {
  let server: SyncServer | undefined
  const start = async (options: SyncServerOptions): Promise<number> => {
    server = await createSyncServer(Object.defineProperties(
      { host: '127.0.0.1', port: 0, heartbeatIntervalMs: 0 },
      Object.getOwnPropertyDescriptors(options),
    ))

    return server.port
  }
  afterEach(async () => {
    vi.restoreAllMocks()
    await server?.close()
    server = undefined
  })

  it('reads the request target as a path and a query, whatever it looks like', async () => {
    const seen: [string, string | null][] = []
    const port = await start({
      authorize: ({ room, token }) => {
        seen.push([room, token])

        return true
      },
    })
    const targets: [target: string, room: string, token: string | null][] = [
      ['/notes?token=t', 'notes', 't'],
      ['/', 'default', null],
      ['/team/notes', 'team/notes', null],
      // Leading slashes are stripped; the first segment is never a host.
      ['//notes?token=t', 'notes', 't'],
      ['//', 'default', null],
      ['//:80', ':80', null],
      ['//[', '[', null],
      ['/%zz', '%zz', null],
      // Absolute form, as a proxy may forward it.
      ['http://relay.example/notes?token=t', 'notes', 't'],
    ]
    for (const [target] of targets) expect(await upgrade(port, target), target).toBe('joined')
    expect(seen).toEqual(targets.map(([, room, token]) => [room, token]))
  })

  it('closes a connection whose target is no URL with 1008, before authorize', async () => {
    const authorize = vi.fn(() => true)
    const port = await start({ authorize })
    expect(await upgrade(port, 'http://[/notes')).toBe(1008)
    expect(authorize).not.toHaveBeenCalled()
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it('rejects the connection when `allowedOrigins` throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const port = await start({
      authorize: () => true,
      allowedOrigins: () => {
        throw new Error('lookup failed')
      },
    })
    expect(await upgrade(port, '/notes', ['Origin: https://app.example'])).toBe(4403)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] sync relay: `allowedOrigins` threw'), expect.any(Error))
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it('rejects the connection when `authorize` throws or its promise rejects', async () => {
    const port = await start({
      authorize: ({ room }) => {
        if (room === 'throws') throw new Error('lookup failed')

        return room === 'rejects' ? Promise.reject(new Error('lookup failed')) : true
      },
    })
    expect(await upgrade(port, '/throws')).toBe(4401)
    expect(await upgrade(port, '/rejects')).toBe(4401)
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it('closes only the connection that could not be handled, with 1011', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let failing = false
    const port = await start({
      // Read per connection, outside the call the relay already guards.
      get authorize() {
        if (failing) throw new Error('unexpected')

        return () => true
      },
    })
    failing = true
    expect(await upgrade(port, '/notes')).toBe(1011)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] sync relay: closed a connection'), expect.any(Error))
    failing = false
    expect(await upgrade(port, '/notes')).toBe('joined')
  })

  it('closes only the connection whose frame could not be handled, with 1011', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // The dev warning for a read-only client's update is the one step of the
    // frame handler outside its own malformed-frame handling.
    vi.spyOn(console, 'warn').mockImplementation(() => {
      throw new Error('unexpected')
    })
    const port = await start({ authorize: () => 'read' })
    const client = new WsClient(`ws://127.0.0.1:${port}/notes`)
    let code: number | undefined
    client.on('open', () => client.send(encodeSyncMessage(MSG_UPDATE, new Uint8Array([0, 0]))))
    client.on('close', (c) => {
      code = c
    })
    await waitFor('the close', () => code !== undefined)
    expect(code).toBe(1011)
    expect(await upgrade(port, '/notes')).toBe('joined')
    await waitFor('both rooms to empty', () => server!.rooms === 0)
  })
})
