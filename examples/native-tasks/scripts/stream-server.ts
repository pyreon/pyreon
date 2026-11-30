#!/usr/bin/env bun
// stream-server — the loopback peer for the useStream device proof
// (TasksApp's /streams screen). Two endpoints:
//
//   GET /sse     Server-Sent Events. A connection WITHOUT `Last-Event-ID`
//                sets `retry: 300`, sends ids 1 and 2, then HALF of event 3,
//                and DESTROYS the socket — a network failure mid-event, not a
//                clean end (a clean end would close the stream instead of
//                reconnecting, on every target). A connection WITH
//                `Last-Event-ID` gets ids 3 and 4 and ends cleanly. Every
//                payload echoes the id the server received as `resumed`, so a
//                reconnect that forgot to resume is visible in the UI.
//   GET /ndjson  Three rows, then a clean end.
//   POST /echo   REFLECTS the request as JSON — method, raw query string,
//                content type, the `x-client` header, the raw body — so the
//                requests screen asserts what reached the wire (#3978).
//   POST /boom   500, for the rejection path.
//   POST /upload Parses a multipart body (#3979) with the platform's own
//                FormData parser and reports each part in order —
//                `name=filename|type|text` for a file, `name=value` for text —
//                so the screen asserts the server could READ what was sent.
//   PUT /echo    The raw-body twin of POST /echo.
//   GET /pages   Cursor pages for the useInfiniteQuery proof: `?cursor=0|1|2`, two
//                items each, `nextCursor` present on pages 0 and 1, absent on 2.
//   /groceries   An in-memory REST collection for the @pyreon/feature CRUD proof: GET (list), POST (create, assigns
//                an id), GET|PUT|DELETE /groceries/<id>. POST /groceries-reset restores the two seeded rows, so a
//                test that resets first replays the same script on every iteration.
//   GET /health  200 — the CI readiness poll.
//   /webview/*   The <WebView> origin-scope proof (#4215), served on two
//                origins (127.0.0.1 and localhost); see webview-scope-pages.ts.
//
// Stateless by design: the response depends only on the request's headers, so
// a retried XCUITest (scripts/native-ios-uitest.ts re-runs a failed test) and relaunches replay the same script. (The
// one exception, /webview/offorigin's hit counter, is keyed by a per-launch
// run id for the same reason.)
//
// Reachability: the iOS Simulator shares the host loopback; the Android job
// runs `adb reverse tcp:8791 tcp:8791`, so the ONE literal
// `http://127.0.0.1:8791` in the shared source works on both.
//
// node:http rather than Bun.serve: destroying the socket mid-body (no
// terminating chunk) is the whole point of /sse, and `res.socket.destroy()` is
// the direct way to do it.
import { createServer } from 'node:http'
import { handleWebViewScope } from './webview-scope-pages'
// The connectPyreonSync relay (OFF-1) runs beside the streams, on its own port.
import './sync-relay'

const port = Number(process.env.PYREON_STREAM_PORT ?? 8791)

type Grocery = { id: string; title: string; done: boolean }
const seedGroceries = (): Grocery[] => [
  { id: '1', title: 'Milk', done: false },
  { id: '2', title: 'Bread', done: false },
]
let groceries = seedGroceries()
let nextGroceryId = 3
const readJson = (req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      resolve(text === '' ? {} : (JSON.parse(text) as Record<string, unknown>))
    })
  })
const sendJson = (res: import('node:http').ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

/** The in-memory /groceries collection (the @pyreon/feature CRUD proof). */
function serveGroceries(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, path: string): void {
  if (path === '/groceries-reset') {
    groceries = seedGroceries()
    nextGroceryId = 3
    sendJson(res, 200, { ok: true })
    return
  }
  const id = path === '/groceries' ? undefined : decodeURIComponent(path.slice('/groceries/'.length))
  void (async () => {
    if (id === undefined && req.method === 'GET') return sendJson(res, 200, groceries)
    if (id === undefined && req.method === 'POST') {
      const body = await readJson(req)
      const row: Grocery = { id: String(nextGroceryId++), title: String(body.title ?? ''), done: body.done === true }
      groceries.push(row)
      return sendJson(res, 201, row)
    }
    const row = groceries.find((g) => g.id === id)
    if (row === undefined) return sendJson(res, 404, { message: 'not found' })
    if (req.method === 'GET') return sendJson(res, 200, row)
    if (req.method === 'PUT') {
      const body = await readJson(req)
      Object.assign(row, body, { id: row.id })
      return sendJson(res, 200, row)
    }
    if (req.method === 'DELETE') {
      groceries = groceries.filter((g) => g.id !== id)
      res.writeHead(204)
      return res.end()
    }
    sendJson(res, 405, { message: 'method not allowed' })
  })()
}

const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0]
  // CORS, so the WEB build of the same source (a Vite origin) can read the
  // streams too: `Last-Event-ID` is not a CORS-safelisted header, so a resumed
  // request is preflighted.
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-headers', 'accept, last-event-id, content-type, x-client')
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  // The <WebView> origin-scope proof's two-origin pages (webview-scope-pages.ts).
  if (handleWebViewScope(req, res, path)) return
  if (path === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok')
    return
  }
  if (path === '/upload') {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', async () => {
      const contentType = String(req.headers['content-type'] ?? '')
      try {
        const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData()
        const parts: string[] = []
        for (const [name, value] of form.entries()) {
          parts.push(
            typeof value === 'string' ? `${name}=${value}` : `${name}=${value.name}|${value.type.split(';')[0]}|${await value.text()}`,
          )
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({ method: req.method ?? '', query: '', contentType: contentType.split(';')[0], client: '', body: parts.join(';') }),
        )
      } catch (error) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: String(error) }))
      }
    })
    return
  }
  if (path === '/echo' || path === '/boom') {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      if (path === '/boom') {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end('{"error":"boom"}')
        return
      }
      const url = req.url ?? ''
      const reply = {
        method: req.method ?? '',
        query: url.includes('?') ? url.slice(url.indexOf('?') + 1) : '',
        contentType: String(req.headers['content-type'] ?? ''),
        client: String(req.headers['x-client'] ?? ''),
        body: Buffer.concat(chunks).toString('utf8'),
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply))
    })
    return
  }
  if (path === '/groceries-reset' || path === '/groceries' || path.startsWith('/groceries/')) {
    serveGroceries(req, res, path)
    return
  }
  if (path === '/pages') {
    const cursor = Number(new URL(req.url ?? '/', 'http://x').searchParams.get('cursor') ?? '0')
    const items = [0, 1].map((i) => ({ id: cursor * 2 + i + 1, title: `p${cursor}-${i}` }))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(cursor >= 2 ? { items } : { items, nextCursor: String(cursor + 1) }))
    return
  }
  if (path === '/ndjson') {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' })
    res.end('{"n":1,"resumed":""}\n{"n":2,"resumed":""}\n{"n":3,"resumed":""}\n')
    return
  }
  if (path === '/sse') {
    const header = req.headers['last-event-id']
    const resumed = typeof header === 'string' ? header : ''
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const ev = (id: number): string => `id: ${id}\ndata: {"n":${id},"resumed":"${resumed}"}\n\n`
    if (resumed === '') {
      res.write(`retry: 300\n\n${ev(1)}${ev(2)}`)
      res.write('id: 3\ndata: {"n":')
      setTimeout(() => res.socket?.destroy(), 100)
    } else {
      res.end(`${ev(3)}${ev(4)}`)
    }
    return
  }
  res.writeHead(404)
  res.end()
})

server.listen(port, '127.0.0.1', () => {
  console.log(`[stream-server] listening on http://127.0.0.1:${port}`)
})
