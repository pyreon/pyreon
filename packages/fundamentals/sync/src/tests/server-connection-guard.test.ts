// @vitest-environment node
// One connection never decides the fate of the relay, against a REAL `ws`
// relay over loopback sockets: whatever an upgrade asks for, and whatever the
// app's own hooks do with it, that ONE connection gets an answer (it joins, or
// it is closed with a code) and the next client is served as usual.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket as WsClient } from 'ws'
import { MSG_UPDATE, encodeSyncMessage } from '../crdt/ws-protocol'
import { type SyncServer, type SyncServerOptions, createSyncServer } from '../server'
import { upgrade } from './raw-upgrade'
import { waitFor } from './ws-wait'

describe('sync relay — a connection is answered on its own', () => {
  let server: SyncServer | undefined
  let cleanup: (() => void) | undefined
  const start = async (options: SyncServerOptions): Promise<number> => {
    server = await createSyncServer({ host: '127.0.0.1', port: 0, heartbeatIntervalMs: 0, ...options })

    return server.port
  }
  afterEach(async () => {
    vi.restoreAllMocks()
    await server?.close()
    server = undefined
    cleanup?.()
    cleanup = undefined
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

  it('closes with 4401 when `authorize` says no, and with 1013 when it throws, rejects or does not answer', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const port = await start({
      authorizeTimeoutMs: 50,
      authorize: ({ room }) => {
        if (room === 'throws') throw new Error('lookup failed')
        if (room === 'rejects') return Promise.reject(new Error('lookup failed'))
        if (room === 'late') return new Promise((resolve) => setTimeout(() => resolve(true), 100))
        if (room === 'late-error') return new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 100))

        return room === 'notes'
      },
    })
    expect(await upgrade(port, '/refused')).toBe(4401)
    expect(error).not.toHaveBeenCalled()
    for (const room of ['throws', 'rejects', 'late', 'late-error']) {
      error.mockClear()
      expect(await upgrade(port, `/${room}`), room).toBe(1013)
      expect(error.mock.calls).toEqual([
        [expect.stringContaining('[Pyreon] sync relay: `authorize` failed'), expect.any(Error)],
      ])
      if (room.startsWith('late')) expect(String(error.mock.calls[0]![1])).toContain('no answer within 50 ms')
    }
    expect(await upgrade(port, '/notes')).toBe('joined')
    // An answer after the timeout opens nothing.
    await new Promise((r) => setTimeout(r, 150))
    await waitFor('the rooms to empty', () => server!.rooms === 0)
  })

  it('closes only the connection that could not be handled, with 1011', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let failing = true
    // A request that fails where the relay calls no hook of the app.
    const http = createServer().prependListener('upgrade', (req) => {
      const { url } = req
      Object.defineProperty(req, 'url', {
        get() {
          if (failing) throw new Error('unexpected')

          return url
        },
      })
    })
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
    cleanup = () => http.close()
    server = await createSyncServer({ server: http, authorize: 'everyone' })
    const { port } = http.address() as AddressInfo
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
