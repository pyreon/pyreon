/**
 * Shared helpers for the tests that spawn a REAL generated runner (the
 * `index.js` / `index.ts` a node or bun adapter build writes) and talk to it
 * over real sockets.
 */
import { execSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { dirname, join } from 'node:path'

export function which(bin: string): string | null {
  try {
    return execSync(`which ${bin}`, { encoding: 'utf-8' }).trim() || null
  } catch {
    return null
  }
}

/**
 * The line every generated runner prints once it is listening, with the port
 * it actually bound.
 */
const LISTENING = /running on http:\/\/localhost:(\d+)/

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
 * a fresh port. Rejects (with the runner's output) if it exits first or
 * prints nothing for 10 s. Stopped by PID, never pkill.
 */
export async function startRunner(
  bin: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<{ port: number; stop: () => Promise<void>; log: () => string }> {
  const entry = args[args.length - 1] as string
  const token = `__pyreon-harness-${randomBytes(8).toString('hex')}.txt`
  const tokenFile = join(dirname(entry), 'client', token)
  await mkdir(dirname(tokenFile), { recursive: true })
  await writeFile(tokenFile, token)
  try {
    const attempts: string[] = []
    for (let attempt = 0; attempt < 5; attempt++) {
      const runner = await spawnRunner(bin, args, env)
      const answer = await raw(runner.port, `/${token}`).then(
        (r) => r.body.toString(),
        (err: Error) => `request failed: ${err.message}`,
      )
      if (answer === token) return runner
      attempts.push(`port ${runner.port}: ${answer.slice(0, 80)}`)
      await runner.stop()
    }
    throw new Error(
      `[harness] another process answered on every port the runner got:\n${attempts.join('\n')}`,
    )
  } finally {
    await rm(tokenFile, { force: true })
  }
}

async function spawnRunner(
  bin: string,
  args: string[],
  env: Record<string, string>,
): Promise<{ port: number; stop: () => Promise<void>; log: () => string }> {
  const proc = spawn(bin, args, {
    env: { ...process.env, NODE_ENV: 'production', PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  proc.stderr?.on('data', (d) => (log += String(d)))
  let startTimer: ReturnType<typeof setTimeout> | undefined
  let onExit: (() => void) | undefined
  let port: number
  try {
    port = await new Promise<number>((resolve, reject) => {
      proc.stdout?.on('data', (d) => {
        log += String(d)
        const match = LISTENING.exec(log)
        if (match) resolve(Number(match[1]))
      })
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
    if (proc.exitCode !== null) return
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

  return { port, stop, log: () => log }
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
