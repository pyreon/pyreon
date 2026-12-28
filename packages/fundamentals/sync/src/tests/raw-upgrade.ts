// A WebSocket upgrade written to the socket as it is, for the relay suites.
import { connect } from 'node:net'
import { waitFor } from './ws-wait'

export type Outcome = number | 'joined'

/**
 * Upgrade with `target` written into the request line as it is (the `ws` client
 * and `fetch` normalize a URL first) and report the relay's first frame: the
 * code of a close frame, or `'joined'` for document state.
 */
export async function upgrade(port: number, target: string, headers: string[] = []): Promise<Outcome> {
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
