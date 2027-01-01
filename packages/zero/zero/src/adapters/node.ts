import type { Adapter, AdapterBuildOptions, AdapterRevalidateResult } from '../types'
import { NODE_ADAPTER_OUTPUT, ADAPTER_RESERVED_OUTPUTS } from './contract'
import { SCHEDULER_RUNTIME, serializeJobs } from './cron'
import { stageClientThenServer, stagePrerenderedPaths } from './stage'
import { cacheControlRuntime, STATIC_MIME_TYPES } from './mime'
import { pageFileRuntime } from './page-files'
import { REQUEST_RUNTIME } from './request-runtime'
import { writeSecurityHeadersFile } from './host-headers'
import { nodeStaticReadRuntime, precompressOptions, precompressStaticFiles } from './precompress'
import { securityRuntime } from './security-runtime'
import { STATIC_PATH_RUNTIME, staticBasePrefix } from './static-path'
import { REPORT_UNHEARD_ERRORS, UNHEARD_ERRORS_RUNTIME } from './unheard-errors'
import { validateBuildInputs } from './validate'

/**
 * Node.js adapter — generates a standalone server entry using node:http.
 *
 * **SSG mode (PR J)**: no-op. Node adapter exists for serving the SSR
 * runtime; SSG output is already complete static HTML — serve it with
 * any static-file server (`bun preview` / nginx / Caddy / `npx serve`).
 * Use `staticAdapter()` if you want explicit SSG semantics.
 */
export interface NodeAdapterOptions {
  /**
   * Run `export const schedule` API routes on an in-process cron inside the
   * emitted runner (UTC, minute resolution). Opt-in: a self-hosted server
   * scaled to N instances would run every job N times, so enabling it is a
   * statement that exactly one instance runs the schedule. Without it, a
   * `schedule` export fails the build rather than being silently ignored.
   */
  scheduler?: boolean
  /**
   * Write `.br` / `.gz` siblings of every compressible client file (JS, CSS,
   * HTML, SVG, JSON, …; not source maps) at build time, and serve the best one
   * the client accepts (`Content-Encoding` + `Vary: Accept-Encoding`; never
   * `.br` to a client that only takes gzip). Nothing in front of a self-hosted
   * Node server compresses the static files otherwise, and they are the largest
   * responses of a page load.
   *
   * Cost: the client output on disk grows (each sibling is up to the
   * original's size; typically +50% to +100% in total), the build takes
   * longer (brotli at maximum quality), and static responses gain
   * `Vary: Accept-Encoding`. Set `false` when a reverse proxy or CDN in front
   * already compresses. Default: on, unless `zero({ compression: false })`;
   * `compression.encodings` and `compression.threshold` apply here too.
   */
  precompress?: boolean
}

export function nodeAdapter(adapterOptions: NodeAdapterOptions = {}): Adapter {
  return {
    name: 'node',
    reservedOutputs: ADAPTER_RESERVED_OUTPUTS.node,
    capabilities: { schedules: adapterOptions.scheduler === true },
    async build(options: AdapterBuildOptions) {
      if (options.kind === 'ssg') {
        // No runner for a prerendered dist; the host that serves it may read `_headers`.
        await writeSecurityHeadersFile({ dir: options.outDir, config: options.config, assetsDir: options.assetsDir, dialect: 'portable' })
        return
      }
      await validateBuildInputs(options)
      const { writeFile, mkdir } = await import('node:fs/promises')
      const { join } = await import('node:path')

      const outDir = options.outDir
      await mkdir(outDir, { recursive: true })

      // Stage client → outDir/client and server → outDir/server. The zero SSR
      // plugin passes clientOutDir === outDir with the server bundle already at
      // outDir/server, so a naive cp would copy a directory into its own
      // subtree → EINVAL. `stageClientThenServer` per-entry-copies the client
      // into client/ (auto-preserving the server subdir + the scaffold files we
      // write next) and no-ops the already-in-place server copy.
      await stageClientThenServer(options, {
        clientDest: join(outDir, NODE_ADAPTER_OUTPUT.clientDir),
        serverDest: join(outDir, NODE_ADAPTER_OUTPUT.serverDir),
        preserve: [NODE_ADAPTER_OUTPUT.runnerEntry, 'package.json'],
      })
      await stagePrerenderedPaths(outDir, join(outDir, NODE_ADAPTER_OUTPUT.serverDir))
      const precompress = precompressOptions(adapterOptions.precompress, options.config.compression)
      if (precompress !== null) await precompressStaticFiles(join(outDir, NODE_ADAPTER_OUTPUT.clientDir), precompress)

      // Generate standalone server entry
      const port = options.config.port ?? 3000
      // Opt-in in-process cron for `export const schedule` API routes: each
      // job calls the SSR handler IN-PROCESS with a GET for its path.
      const jobs = adapterOptions.scheduler ? (options.deploy?.schedules ?? []) : []
      const schedulerBlock = jobs.length === 0
        ? ''
        : `\n${SCHEDULER_RUNTIME}\n__pyreonStartScheduler(${serializeJobs(jobs)}, (path) => handler(new Request(new URL(path, \`http://localhost:\${PORT}\`))))\n`
      // The hashed-asset URL prefix (`/<assetsDir>/`, default `/assets/`) baked
      // into the emitted handler so a custom `build.assetsDir` still gets
      // immutable cache. Static lookups are made on the BASE-STRIPPED path:
      // Vite emits `<base>assets/…` URLs, but the client dir holds `assets/…`,
      // so without the strip a subpath deploy served every asset as a page.
      const assetPrefix = `/${options.assetsDir ?? 'assets'}/`
      const basePrefix = staticBasePrefix(options.config.base)
      const serverEntry = `
import { createServer } from "node:http"
import { readFile, realpath } from "node:fs/promises"
import { join, extname, sep } from "node:path"
import { PassThrough, Readable } from "node:stream"
import { fileURLToPath } from "node:url"

const __dirname = fileURLToPath(new URL(".", import.meta.url))
const handler = (await import("./${NODE_ADAPTER_OUTPUT.serverDir}/entry-server.js")).default

// Phase 2 — hybrid static-first. Routes declaring \`renderMode = 'ssg'\` are
// prerendered at build time and listed in \`${NODE_ADAPTER_OUTPUT.serverDir}/_pyreon-ssg-paths.json\` (the
// prerendered-paths manifest the SSG pass writes). Serving those straight
// from disk skips the SSR render entirely; a path missing from the manifest
// (or whose file vanished) falls through to SSR — graceful, never a 404.
// Loaded ONCE at boot (the set is immutable for a deploy).
let prerenderedPaths = new Set()
try {
  const manifestRaw = await readFile(join(__dirname, "${NODE_ADAPTER_OUTPUT.serverDir}", "_pyreon-ssg-paths.json"), "utf-8")
  const parsed = JSON.parse(manifestRaw)
  if (parsed && Array.isArray(parsed.paths)) prerenderedPaths = new Set(parsed.paths)
} catch {}

const MIME_TYPES = ${JSON.stringify(STATIC_MIME_TYPES)}
${cacheControlRuntime(assetPrefix)}
${pageFileRuntime(options.config.ssg?.format)}
${STATIC_PATH_RUNTIME}
const clientFiles = await __pyreonClientFiles(join(__dirname, "${NODE_ADAPTER_OUTPUT.clientDir}"), realpath)
${nodeStaticReadRuntime(precompress !== null)}
// The request's real origin. Server actions compare the browser's \`Origin\`
// header against it (CSRF baseline), so a hardcoded "http://localhost" made
// every same-origin browser action a 403. \`X-Forwarded-Proto\` is honoured only
// behind a proxy you declare with TRUST_PROXY=1 — otherwise any client could
// claim to be https.
const TRUST_PROXY = process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true"
// \`ORIGIN\` (e.g. "https://example.com") fixes the origin for every request:
// without it the client's \`Host\` header chooses it, and SSR code that
// resolves against the request origin (a relative fetch, \`new URL(p, ctx.url)\`)
// follows the client to any host it names.
const FIXED_ORIGIN = __pyreonFixedOrigin(process.env.ORIGIN)
function requestOrigin(req) {
  if (FIXED_ORIGIN !== null) return FIXED_ORIGIN
  const forwarded = TRUST_PROXY ? String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() : ""
  const proto = forwarded || (req.socket.encrypted ? "https" : "http")
  return \`\${proto}://\${req.headers.host ?? "localhost"}\`
}

// \`base\` (e.g. "/app"), removed before any static lookup. Routing gets the
// full URL — the SSR handler strips base itself.
const BASE = ${JSON.stringify(basePrefix)}

// The static answer for a request path, or \`null\` when the SSR handler owns
// it. Serves any existing public file, with or without an extension. The root
// "/" deliberately has NO index.html mapping and names a folder, so it falls
// through to the SSR handler — that's the fix for "/" shipping the unfilled
// <!--pyreon-app--> shell. So does every path that names no file. (An explicit
// "/index.html" request serves the template shell — a harmless non-canonical
// edge the client still hydrates.)
async function serveStatic(pathname, acceptEncoding) {
  const path = __pyreonStaticPath(pathname, BASE)
  if (path === null) return null
  const read = async (name) => {
    const file = await clientFiles.file(name)
    if (file === null) return null
    // A directory, or a file that vanished since: not a static answer.
    return readStatic(file, acceptEncoding).catch(() => null)
  }
  const answer = (file, contentType, cacheControl) => ({
    data: file.data,
    headers: {
      "content-type": contentType,
      "cache-control": cacheControl,
      "content-length": file.data.byteLength,
      ...file.headers,
    },
  })
  // Hybrid static-first: prerendered route → serve its file. File missing →
  // the lookups below, then SSR.
  const pageFile = __pyreonPageFile(prerenderedPaths, path, pathname)
  if (pageFile !== null) {
    const page = await read(pageFile)
    if (page !== null) return answer(page, "text/html", __pyreonCacheControl(pageFile))
  }
  const file = await read(path)
  if (file === null) return null
  return answer(file, MIME_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream", __pyreonCacheControl(path))
}

// The request URL: origin from the transport + Host, the request-target only
// as a PATH. \`new URL(req.url, origin)\` let a target like \`//other.host/x\`
// pick the URL's origin, which the server-action CSRF check compares against.
${REQUEST_RUNTIME}
${securityRuntime(options.config)}
// The security headers go on every answer built here, errors included. The
// app's own answers got theirs in the request pipeline: \`respond\` takes these
// off again before one goes out.
function setSecurityHeaders(req, res) {
  const security = __pyreonSecurityHeaders(__pyreonRequestUrl(req.url, requestOrigin(req)))
  for (const name of Object.keys(security)) res.setHeader(name, security[name])
  return Object.keys(security)
}

function answerText(res, status, text) {
  res.writeHead(status, { "content-type": "text/plain" })
  res.end(text)
}

// A request that failed: 500 without the error's text, or, when the head is
// already out, an aborted response (a normal end would make a truncated body
// look complete). Never throws.
function answerFailure(req, res, err) {
  try {
    __pyreonLogFailure("[Pyreon] Request failed:", req.method, JSON.stringify(req.url), err)
  } catch {}
  try {
    if (res.headersSent) {
      res.destroy()
      return
    }
    for (const name of res.getHeaderNames()) res.removeHeader(name)
    setSecurityHeaders(req, res)
    // A refused \`writeHead\` leaves its reason phrase behind.
    res.statusMessage = ""
    answerText(res, 500, "Internal Server Error")
  } catch {
    res.destroy()
  }
}

// The answer is out and the request body is still arriving. A body somebody
// reads (\`return new Response(null, { status: 202 })\` and go on) is left
// alone. One nobody reads pauses the socket, so a later request on it is never
// seen, and closing at once can reset the connection before the client has read
// the answer. So the rest of it is read and dropped, for a limited time
// (RFC 9112, section 9.6). A client that finishes keeps its connection; one
// that does not is cut off.
// A body that was passed on (\`request.clone()\`, a \`fetch\` that answered early)
// looks the same whether its reader is slow or gone. A reader may take nothing
// for as long as node keeps an idle connection (5 s): then node would close it,
// and the rest is dropped instead.
const DISCARD_MS = 2000
// How long a handler has after its answer to start reading (an error, status
// 400 or higher, does not wait). Also how often to look whether the body still
// has a reader: nothing reports a released one.
const READER_CHECK_MS = 1000
function __pyreonFinishBody(req, res, upload, body) {
  const socket = req.socket
  let timer
  let ended = false
  // On a connection that ends with this answer (\`Connection: close\`,
  // HTTP/1.0) only our side ends until the body is in. node has no option for
  // it: it always calls this method once the last answer is written.
  const endOurSide = () => {
    ended = true
    socket.end()
  }
  socket.destroySoon = endOurSide
  const done = () => {
    clearTimeout(timer)
    req.off("timeout", idle)
    req.off("close", done)
    socket.off("close", lost)
    // By now the next request on the connection can have put its own there.
    if (socket.destroySoon === endOurSide) delete socket.destroySoon
    if (ended) socket.destroySoon()
  }
  // node reports a client that leaves now to nobody: tell the reader, unless
  // the body is in and only waits to be read.
  const lost = () => {
    if (!req.complete) upload.destroy(new Error("[Pyreon] Client disconnected before the request body was complete."))
    done()
  }
  const drop = () => {
    clearTimeout(timer)
    timer = setTimeout(() => socket.destroy(), DISCARD_MS).unref()
    req.unpipe(upload)
    upload.destroy(new Error("[Pyreon] The request body was not read for too long: the rest of it was dropped."))
    req.resume()
  }
  // Nothing moved on the connection. With a listener node leaves it to us: a
  // body that waits for its reader is dropped, a client that stopped sending is
  // cut off, as node does it.
  const idle = () => {
    if (upload.readableLength > 0) drop()
    else socket.destroy()
  }
  const check = () => {
    if (req.complete) return done()
    if (upload.destroyed || !body.locked) drop()
    else timer = setTimeout(check, READER_CHECK_MS).unref()
  }
  req.on("timeout", idle)
  req.on("close", done)
  socket.on("close", lost)
  // No wait for a reader when the body was given up (over its limit), or when
  // the answer is an error: many clients read it only after sending the body.
  if (upload.destroyed || res.statusCode >= 400) check()
  else timer = setTimeout(check, READER_CHECK_MS).unref()
}

// One catch around the whole callback: whatever fails while a request is
// handled is answered for that request, and nothing rejects out of here.
const server = createServer((req, res) => respond(req, res).catch((err) => answerFailure(req, res, err)))

async function respond(req, res) {
  const securityNames = setSecurityHeaders(req, res)
  if (__pyreonUnsupportedMethod(req.method)) {
    answerText(res, 501, "Not Implemented")
    return
  }
  const url = __pyreonRequestUrl(req.url, requestOrigin(req))
  if (url === null) {
    answerText(res, 400, "Bad Request")
    return
  }

  if (req.method === "GET" || req.method === "HEAD") {
    const hit = await serveStatic(url.pathname, req.headers["accept-encoding"])
    if (hit !== null) {
      // Node sends no body for HEAD.
      res.writeHead(200, hit.headers)
      res.end(hit.data)
      return
    }
  }

  // Fall through to SSR handler.
  const headers = {}
  for (const [key, value] of Object.entries(req.headers)) {
    if (value) headers[key] = Array.isArray(value) ? value.join(", ") : value
  }

  // The handler reads the body through its own stream, so giving that up (a
  // body over the limit is cancelled) leaves \`req\` readable for
  // \`__pyreonFinishBody\`. Node itself drops a body \`Request\` never got (GET).
  const upload = req.method === "GET" || req.method === "HEAD" ? null : req.pipe(new PassThrough())
  if (upload !== null) upload.on("error", () => {})
  const uploadBody = upload === null ? null : Readable.toWeb(upload)

  // Client disconnect (closed tab, aborted fetch), tracked BEFORE the handler
  // runs: \`close\` can fire during the render, and a runner that subscribes
  // after awaiting the handler waits for an event that already happened (a
  // \`drain\` that never comes). One idempotent \`gone()\` aborts the request's
  // signal (a streamed render stops), cancels the body exactly once (an endless
  // stream, a render and any compressor behind it stop), and wakes a pending
  // backpressure wait. A \`close\` after a normal finish is not a disconnect.
  const disconnect = new AbortController()
  let body = null
  let bodyCancelled = false
  let wake = null
  const cancelBody = () => {
    if (bodyCancelled || body === null) return
    bodyCancelled = true
    body.cancel(disconnect.signal.reason).catch(() => {})
  }
  const gone = () => {
    if (disconnect.signal.aborted || res.writableFinished) return
    disconnect.abort(new Error("[Pyreon] Client disconnected before the response finished."))
    cancelBody()
    if (upload !== null) upload.destroy(disconnect.signal.reason)
    if (wake !== null) wake()
  }
  res.once("close", gone)
  if (res.destroyed || req.socket.destroyed) gone()

  // Forward the body. Without it every POST/PUT reached API routes and
  // actions EMPTY, and a handler calling \`req.json()\` threw.
  const request = new Request(url.href, {
    method: req.method,
    headers,
    signal: disconnect.signal,
    ...(uploadBody !== null ? { body: uploadBody, duplex: "half" } : {}),
  })
  // The client's socket address, for rate limiting and logging (read by
  // remoteAddress(req) from @pyreon/server). Set on the Request, not a
  // header, so a client cannot forge it.
  request[Symbol.for("pyreon.remoteAddress")] = req.socket.remoteAddress
  // Held until the answer is out. A handler that waits only for its request's
  // signal keeps nothing alive: a collection would take the request, and with
  // it the news that the client left.
  res.pyreonRequest = request

  try {
    let response
    try {
      response = await handler(request)
    } catch (err) {
      // A handler that gave up because THIS client left is not a failure: the
      // error is the disconnect's own reason (a \`fetch\` given the request's
      // signal rejects with it), or wraps it as its \`cause\`. Any other error,
      // another AbortError included (an upstream timeout), is logged even if
      // the client is gone.
      const reason = disconnect.signal.reason
      const ownAbort = disconnect.signal.aborted && (err === reason || (err != null && err.cause === reason))
      if (!ownAbort) __pyreonLogFailure("[Pyreon] Request failed:", req.method, url.pathname, err)
      if (disconnect.signal.aborted) return
      answerText(res, 500, "Internal Server Error")
      return
    }

    // Take the body reader BEFORE the head goes out, inside a try: a body that
    // cannot be read (locked by code that already consumed it) gets a 500.
    let reader = null
    try {
      reader = response.body ? response.body.getReader() : null
    } catch (err) {
      console.error("[Pyreon] Response body unreadable:", req.method, url.pathname, err)
      if (disconnect.signal.aborted) return
      answerText(res, 500, "Internal Server Error")
      return
    }
    body = reader
    // The client left during the render: nothing to send, stop the body.
    if (disconnect.signal.aborted) {
      cancelBody()
      return
    }

    // Every Set-Cookie value, as an array: copying the headers into an object
    // one entry at a time kept only the last cookie (#5176).
    const responseHeaders = {}
    response.headers.forEach((v, k) => { if (k !== "set-cookie") responseHeaders[k] = v })
    const cookies = response.headers.getSetCookie()
    if (cookies.length > 0) responseHeaders["set-cookie"] = cookies
    for (const name of securityNames) res.removeHeader(name)
    try {
      res.writeHead(response.status, responseHeaders)
    } catch (err) {
      // Node refuses header values and statuses a web Response accepts (a
      // control character, status 0). Nothing was sent yet: answer 500, and
      // release the body nobody will read.
      cancelBody()
      answerFailure(req, res, err)
      return
    }

    // Pipe the Response body stream directly to res instead of buffering
    // the whole body via response.text(). For mode: 'stream' SSR (Suspense
    // out-of-order streaming) the pre-fix \`await response.text()\` drained
    // every Suspense chunk server-side and arrived at the client all at
    // once at the end — silently defeating streaming. For mode: 'string'
    // the body is a single chunk and this loop runs once with identical
    // observable behaviour.
    if (reader === null) {
      res.end()
      return
    }
    try {
      while (!disconnect.signal.aborted) {
        const { value, done } = await reader.read()
        if (done || disconnect.signal.aborted) break
        // Honour the socket's backpressure (a slow client must not make the
        // body buffer in memory). \`gone()\` wakes this wait.
        if (!res.write(value)) {
          await new Promise((resolve) => {
            if (disconnect.signal.aborted) return resolve()
            wake = () => {
              res.off("drain", wake)
              wake = null
              resolve()
            }
            res.once("drain", wake)
          })
        }
      }
    } catch (err) {
      if (disconnect.signal.aborted) return
      // The head (and maybe part of the body) is out: a normal end would make
      // a truncated body look complete (and a truncated compressed body look
      // valid). Destroying the socket ends it as aborted: no terminating chunk,
      // or fewer bytes than its Content-Length.
      __pyreonLogFailure("[Pyreon] Response stream failed:", url.pathname, err)
      res.destroy()
      return
    }
    if (!disconnect.signal.aborted) res.end()
  } finally {
    res.off("close", gone)
    if (upload !== null && !req.complete && !req.destroyed) __pyreonFinishBody(req, res, upload, uploadBody)
  }
}

${UNHEARD_ERRORS_RUNTIME}
// Honor \`$PORT\` at runtime (Vercel / Heroku / Cloud Run / CI all set it),
// falling back to the build-time configured port (default 3000). A set-but-
// empty \`PORT\` falls back too; \`PORT=0\` binds an ephemeral port.
const PORT = process.env.PORT ? Number(process.env.PORT) : ${port}
// A port that the server does not get. node tells it as an event, and throws it
// when nobody listens. That is not enough: an error that is thrown right after
// an awaited file operation can be lost (seen on Node 26.1).
const NO_PORT = {
  EADDRINUSE: "Another program uses it. Stop that program, or set PORT to a free port.",
  EACCES: "This user may not use it. Set PORT to a port from 1024 up, or give the process the right to use this one.",
}
function cannotListen(error) {
  console.error("[Pyreon] The server cannot listen on port " + PORT + ". " + (NO_PORT[error.code] ?? ""), error)
  process.exit(1)
}
server.once("error", cannotListen)
// The port actually bound (\`PORT=0\` asks the OS for one), not the requested one.
server.listen(PORT, () => {
  server.off("error", cannotListen)
${REPORT_UNHEARD_ERRORS}  console.log(\`\\n  ⚡ Zero production server running on http://localhost:\${server.address().port}\\n\`)
})
${schedulerBlock}`.trimStart()

      await writeFile(join(outDir, NODE_ADAPTER_OUTPUT.runnerEntry), serverEntry)
      await writeFile(join(outDir, 'package.json'), JSON.stringify({ type: 'module' }, null, 2))
    },
    async revalidate(_path: string): Promise<AdapterRevalidateResult> {
      // Self-hosted Node has no platform-driven ISR. Real ISR support
      // requires a reverse-proxy cache (nginx/varnish) + your own
      // cache-purge wiring, OR mode: 'isr' for runtime LRU caching.
      // This no-op preserves the Adapter API contract; user code that
      // calls `adapter.revalidate(path)` against a self-hosted Node
      // deploy gets the same `accepted: false` shape as the static
      // adapter, so migrating between adapters doesn't surprise.
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] nodeAdapter.revalidate() is a no-op — a self-hosted Node server has no host to ask. Export the server from src/entry-server.ts and call its `revalidateNow(path)`, from an API route with `revalidateHandler`.',
        )
      }

      return { accepted: false }
    },
  }
}
