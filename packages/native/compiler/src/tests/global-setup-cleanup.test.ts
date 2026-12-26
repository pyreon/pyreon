// The run-wide state the native-compiler globalSetup creates must be removed
// however the run ends. Vitest answers SIGINT / SIGTERM with process.exit(),
// so a globalSetup teardown alone never runs on Ctrl-C or on the pre-push
// hook's time cap (SIGTERM), and each interrupted run left its Swift module
// cache behind (66 MB for Foundation + SwiftUI). Each case runs the REAL setup
// in a `bun` child whose TMPDIR is a private parent created here.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SWIFT_MODULE_CACHE_ENV } from '../validate'

const SETUP = resolve(import.meta.dirname, 'global-setup-kotlin-daemon.ts')

const CHILD = `
import setup from ${JSON.stringify(SETUP)}
const stop = setup({ config: { maxWorkers: 1 } })
console.log(process.env.${SWIFT_MODULE_CACHE_ENV})
const mode = process.argv[2]
if (mode === 'exit') process.exit(4)
if (mode === 'teardown') { stop(); stop(); process.exit(0) }
setInterval(() => {}, 1000)
`

let parent = ''

function script(): string {
  const file = join(parent, 'child.ts')
  writeFileSync(file, CHILD)
  return file
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: parent, PYREON_KOTLIN_DAEMON: '0' }
  // Inherited from this run's own setup: the child must create its own.
  delete env[SWIFT_MODULE_CACHE_ENV]
  delete env.PYREON_SKIP_NATIVE_VALIDATE

  return env
}

const caches = (): string[] => readdirSync(parent).filter((n) => n.startsWith('pyreon-swift-module-cache-'))

beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), 'pyreon-global-setup-cleanup-'))
})

afterEach(() => {
  rmSync(parent, { recursive: true, force: true })
})

describe('globalSetup cleanup', () => {
  it.each(['SIGINT', 'SIGTERM'] as const)('removes the Swift module cache when the run gets %s', async (signal) => {
    const r = await new Promise<{ dir: string; signal: NodeJS.Signals | null }>((done, fail) => {
      const child = spawn('bun', [script(), 'wait'], { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      child.stdout.on('data', (b: Buffer) => {
        out += b.toString()
        if (out.includes('\n')) child.kill(signal)
      })
      child.on('error', fail)
      child.on('close', (_code, sig) => done({ dir: out.split('\n')[0]!.trim(), signal: sig }))
    })
    expect(r.dir.startsWith(parent)).toBe(true)
    expect(r.signal).toBe(signal)
    expect(existsSync(r.dir)).toBe(false)
    expect(caches()).toEqual([])
  })

  it('removes it on a normal exit without a teardown', () => {
    const r = spawnSync('bun', [script(), 'exit'], { encoding: 'utf8', env: childEnv() })
    expect(r.status).toBe(4)
    expect(r.stdout.trim().startsWith(parent)).toBe(true)
    expect(caches()).toEqual([])
  })

  it('removes it on teardown, and a second teardown is harmless', () => {
    const r = spawnSync('bun', [script(), 'teardown'], { encoding: 'utf8', env: childEnv() })
    expect(r.status).toBe(0)
    expect(caches()).toEqual([])
  })
})
