// Run by `hold-body-bun-wire.test.ts` under `bun`: serve held bodies through
// Bun.serve and print what reaches the wire, as one JSON line.
import '../../index'
import { _holdResponseBody, _withHandlerScope } from '../../internal'

const bodies: Record<string, () => Response> = {
  string: () => new Response('hi', { headers: { 'content-type': 'text/plain' } }),
  blob: () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })),
}
const handler = _withHandlerScope(async (req) => _holdResponseBody(bodies[new URL(req.url).pathname.slice(1)]!(), req))
const server = Bun.serve({ port: 0, fetch: handler })
const out: Record<string, unknown> = {}
for (const kind of Object.keys(bodies)) {
  const res = await fetch(`http://localhost:${server.port}/${kind}`)
  out[kind] = { type: res.headers.get('content-type'), length: res.headers.get('content-length'), bytes: (await res.arrayBuffer()).byteLength }
}
server.stop(true)
process.stdout.write(`${JSON.stringify(out)}\n`)
