/**
 * Shared helpers for the tests that spawn a REAL generated runner (the
 * `index.js` / `index.ts` / `main.js` a node, bun or deno adapter build
 * writes) and talk to it over real sockets.
 */
import { execSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function which(bin: string): string | null {
  try {
    return execSync(`which ${bin}`, { encoding: 'utf-8' }).trim() || null
  } catch {
    return null
  }
}

/**
 * The line that says a runner is listening, with the port it actually bound:
 * printed by the node and bun runners themselves, and by Deno for the deno one
 * (`Listening on http://0.0.0.0:8000/ (http://localhost:8000/)`).
 */
const LISTENING = /(?:running|Listening) on http:\/\/[\w.[\]:]+?:(\d+)/

/**
 * Spawn a runner on an OS-assigned port (`PORT=0` unless `env.PORT` says
 * otherwise) and resolve with the port it printed once listening. No port is
 * picked here and released for the child to take later.
 *
 * The port alone does not identify the runner on a shared machine: a runner
 * bound to the IPv6 wildcard (`::`, node's default) can share its port number
 * with another process's `127.0.0.1` listener, and a request to
 * `127.0.0.1:<port>` then reaches THAT process (macOS allows the overlap;
 * reproduced). So readiness also asks `127.0.0.1:<port>` for a per-run token
 * file placed in the runner's client dir (`<entry dir>/client`); only this
 * runner returns it. On a mismatch the runner is stopped and started again on
 * a fresh port. Rejects (with the runner's output) if it exits by itself or
 * prints nothing for 10 s. Stopped by PID, never pkill.
 *
 * `base`: the runner's base path without its trailing slash; static files
 * (the token's too) are served under it.
 */
export async function startRunner(
  bin: string,
  args: string[],
  env: Record<string, string> = {},
  base = '',
): Promise<Runner> {
  const entry = args[args.length - 1] as string
  const token = `__pyreon-harness-${randomBytes(8).toString('hex')}.txt`
  const tokenFile = join(dirname(entry), 'client', token)
  await mkdir(dirname(tokenFile), { recursive: true })
  await writeFile(tokenFile, token)
  try {
    const attempts: string[] = []
    for (let attempt = 0; attempt < 5; attempt++) {
      const runner = await spawnRunner(bin, args, env)
      const answer = await raw(runner.port, `${base}/${token}`).then(
        (r) => r.body.toString(),
        (err: Error) => `request failed: ${err.message}`,
      )
      if (answer === token) return runner
      attempts.push(`port ${runner.port}: ${answer.slice(0, 80)}`)
      await runner.stop()
      // Bun ends a process for an error of its start only when the whole start has run, so it has said that it listens.
      const code = await runner.ended
      if (code) throw new Error(`runner exited (${code}) before it answered:\n${runner.log()}`)
    }
    throw new Error(
      `[harness] another process answered on every port the runner got:\n${attempts.join('\n')}`,
    )
  } finally {
    await rm(tokenFile, { force: true })
  }
}

/** A runner that listens. */
export interface Runner {
  port: number
  stop: () => Promise<void>
  /** The exit code, once the process has ended and the log is complete; `null` when a signal ended it. */
  ended: Promise<number | null>
  /** Send `signal` and wait for the end: the exit code, or the signal that ended the process. The log is complete then. */
  end: (signal: 'SIGTERM' | 'SIGINT') => Promise<number | string | null>
  log: () => string
}

async function spawnRunner(bin: string, args: string[], env: Record<string, string>): Promise<Runner> {
  const proc = spawn(bin, args, {
    env: { ...process.env, NODE_ENV: 'production', PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const ended = new Promise<number | null>((resolve) => proc.once('close', resolve))
  let log = ''
  let startTimer: ReturnType<typeof setTimeout> | undefined
  let onExit: (() => void) | undefined
  let port: number
  try {
    port = await new Promise<number>((resolve, reject) => {
      // Deno prints its line on stderr.
      for (const output of [proc.stdout, proc.stderr]) {
        output?.on('data', (d) => {
          log += String(d)
          const match = LISTENING.exec(log)
          if (match) resolve(Number(match[1]))
        })
      }
      onExit = () => reject(new Error(`runner exited (${proc.exitCode}) before listening:\n${log}`))
      proc.once('exit', onExit)
      proc.once('error', reject)
      startTimer = setTimeout(
        () => reject(new Error(`runner did not start within 10s:\n${log}`)),
        10000,
      )
    })
  } catch (err) {
    if (proc.exitCode === null) proc.kill('SIGKILL')
    throw err
  } finally {
    clearTimeout(startTimer)
    if (onExit) proc.off('exit', onExit)
  }

  const stop = async (): Promise<void> => {
    if (proc.exitCode !== null || proc.signalCode !== null) return
    proc.kill('SIGTERM')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const exited = await Promise.race([
        new Promise<boolean>((r) => proc.once('exit', () => r(true))),
        new Promise<boolean>((r) => {
          timer = setTimeout(() => r(false), 1000)
        }),
      ])
      if (!exited) proc.kill('SIGKILL')
    } finally {
      clearTimeout(timer)
    }
  }

  const end: Runner['end'] = (signal) =>
    new Promise((resolve) => {
      proc.once('close', (code, endedBy) => resolve(endedBy ?? code))
      proc.kill(signal)
    })

  return { port, stop, ended, end, log: () => log }
}

/**
 * What the emitted Deno runner (`main.js`) uses of `Deno`, over Node, so the
 * WHOLE emitted file runs where Deno is not installed. Real Deno runs it in
 * `e2e/edge-runtimes.spec.ts`, and in `static-path.test.ts` when it is on
 * PATH. As in Deno: a file argument is a path or a file `URL`, the callback's
 * `Request` may carry any method, and the response is written after the
 * callback returned it, with its length. The event `rejectionHandled` gives the
 * error before the promise.
 */
const DENO_HOST = `import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { Readable } from 'node:stream'

const { emit } = process
process.emit = (name, ...given) => emit.call(process, name, ...(name === 'rejectionHandled' ? [new Error('the error'), ...given] : given))

globalThis.Deno = {
  env: { get: (name) => process.env[name] },
  readFile,
  realPath: realpath,
  serve({ port }, callback) {
    const server = createServer(async (req, res) => {
      const bodyless = ['GET', 'HEAD', 'TRACE'].includes(req.method)
      const request = new Request('http://' + req.headers.host + req.url, {
        method: bodyless ? 'GET' : req.method,
        headers: req.headers,
        ...(bodyless ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
      })
      if (bodyless) Object.defineProperty(request, 'method', { value: req.method })
      const response = await callback(request)
      const body = Buffer.from(await response.arrayBuffer())
      res.writeHead(response.status, { 'content-length': body.length, ...Object.fromEntries(response.headers) })
      res.end(body)
    })
    server.listen(port, () => console.log('running on http://localhost:' + server.address().port))
  },
}
`

/** Start the runner `denoAdapter` wrote to `outDir`, under Node with {@link DENO_HOST}. */
export async function startDenoRunner(
  node: string,
  outDir: string,
  env: Record<string, string> = {},
  base = '',
): Promise<Runner> {
  const host = join(outDir, '_deno-host.mjs')
  await writeFile(host, DENO_HOST)
  // The emitted `.js` files are ES modules; Deno needs no marker for that.
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}')

  return startRunner(node, ['--import', pathToFileURL(host).href, join(outDir, 'main.js')], env, base)
}

/** One HTTP/1.1 answer, read from the socket. */
export interface SentAnswer {
  /** The status line, without the protocol: `404 Not Found`. */
  status: string
  /** Header block as sent (lower-cased names). */
  headers: Map<string, string>
  body: string
}

/**
 * Send `requestLine` as it is (`fetch` and `node:http` normalize a URL and
 * refuse some methods) and read the answer until the server closes. Rejects
 * when the connection ends without an answer.
 */
export function send(port: number, requestLine: string, headers: string[] = [], body = ''): Promise<SentAnswer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    const socket = connect(port, '127.0.0.1', () => {
      const given = headers.some((h) => /^host:/i.test(h)) ? headers : ['Host: app.example', ...headers]
      socket.write([`${requestLine} HTTP/1.1`, ...given, 'Connection: close', '', body].join('\r\n'))
    })
    socket.on('data', (d: Buffer) => parts.push(d))
    socket.on('error', reject)
    socket.on('close', () => {
      const text = Buffer.concat(parts).toString()
      const end = text.indexOf('\r\n\r\n')
      if (end === -1) {
        reject(new Error(`no answer to ${JSON.stringify(requestLine)}, got ${JSON.stringify(text)}`))
        return
      }
      const [statusLine = '', ...lines] = text.slice(0, end).split('\r\n')
      const sent = new Map(lines.map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]))
      const rest = text.slice(end + 4)
      resolve({
        status: statusLine.replace(/^HTTP\/1\.1 /, ''),
        headers: sent,
        // Enough for these short bodies: each is one chunk.
        body: sent.get('transfer-encoding') === 'chunked' ? rest.split('\r\n').slice(1, -3).join('\r\n') : rest,
      })
    })
  })
}

export interface RawResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: Buffer
}

/** GET with raw bytes (no client-side decompression). */
export function raw(port: number, path: string, acceptEncoding?: string, method = 'GET'): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding },
      },
      (res) => {
        const parts: Buffer[] = []
        res.on('data', (d: Buffer) => parts.push(d))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(parts),
          }),
        )
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    req.end()
  })
}

export interface Observed {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: Buffer
  /** `IncomingMessage.complete`: the whole message (terminating chunk / full length) arrived. */
  complete: boolean
  /** The response errored (ECONNRESET / "aborted") after it started. */
  error: string | null
}

/** GET that reports what a real `node:http` client saw, also for a broken response. */
export function observe(port: number, path: string, acceptEncoding?: string): Promise<Observed> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        agent: false,
        headers: acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding },
      },
      (res) => {
        const parts: Buffer[] = []
        let error: string | null = null
        res.on('data', (d: Buffer) => parts.push(d))
        res.on('error', (err: NodeJS.ErrnoException) => {
          error = err.code ?? err.message
        })
        res.on('close', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(parts),
            complete: res.complete,
            error,
          }),
        )
      },
    )
    req.on('error', reject)
    req.end()
  })
}
