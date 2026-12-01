/**
 * Shared helpers for the tests that spawn a REAL generated runner (the
 * `index.js` / `index.ts` a node or bun adapter build writes) and talk to it
 * over real sockets.
 */
import { execSync, spawn } from 'node:child_process'
import { request as httpRequest } from 'node:http'
import { createServer as createNetServer } from 'node:net'

export function which(bin: string): string | null {
  try {
    return execSync(`which ${bin}`, { encoding: 'utf-8' }).trim() || null
  } catch {
    return null
  }
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, () => {
      const addr = srv.address()
      const port = addr && typeof addr === 'object' ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

/** Spawn a runner, wait until it answers, return a stopper (by PID, never pkill). */
export async function startRunner(
  bin: string,
  args: string[],
  port: number,
): Promise<{ stop: () => Promise<void>; log: () => string }> {
  const proc = spawn(bin, args, {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  proc.stdout?.on('data', (d) => (log += String(d)))
  proc.stderr?.on('data', (d) => (log += String(d)))
  const deadline = Date.now() + 10000
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`runner exited (${proc.exitCode}):\n${log}`)
    try {
      await fetch(`http://127.0.0.1:${port}/__ping__`, { signal: AbortSignal.timeout(200) })
      break
    } catch {
      if (Date.now() > deadline) {
        proc.kill('SIGKILL')
        throw new Error(`runner did not start within 10s:\n${log}`)
      }
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  const stop = async (): Promise<void> => {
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

  return { stop, log: () => log }
}

export interface RawResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: Buffer
}

/** GET with raw bytes (no client-side decompression). */
export function raw(port: number, path: string, acceptEncoding?: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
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
