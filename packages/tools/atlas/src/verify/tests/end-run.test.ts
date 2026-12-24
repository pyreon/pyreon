/**
 * The last words of a run: the whole error reaches a slow reader, and the exit
 * code is 1 whatever else the run still does. Real processes show it under both
 * runtimes; what no pipe does on request is checked with a stand-in for it.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'
import { exitAfterFlush } from '@pyreon/ansi'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { endRun, printNow } from '../end-run'

vi.mock('@pyreon/ansi', () => ({ exitAfterFlush: vi.fn() }))

const CHILD = join(import.meta.dirname, 'fixtures/end-run-child.mjs')
/** Several times what a pipe holds. */
const SIZE = 300_000

/** Both streams are read 300 ms late, as by a busy CI job. */
function run(runtime: string, mode: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done, failed) => {
    // Node finds the source of `@pyreon/ansi` by this condition too, as Bun does by itself.
    const flags = runtime === 'node' ? ['--conditions=bun'] : []
    const child = spawn(runtime, [...flags, CHILD, mode, String(SIZE)], { stdio: ['ignore', 'pipe', 'pipe'] })
    const heard = { stdout: '', stderr: '' }
    for (const name of ['stdout', 'stderr'] as const) {
      child[name].pause()
      setTimeout(() => child[name].resume(), 300)
      child[name].on('data', (chunk) => (heard[name] += chunk))
    }
    child.on('error', failed)
    child.on('close', (code) => done({ code, ...heard }))
  })
}

describe.each(['bun', 'node'])('under %s', (runtime) => {
  it.each(['exits', 'ends', 'goes-on'])('the error is whole and the code is 1, when the rest of the run %s', async (mode) => {
    const { code, stdout, stderr } = await run(runtime, mode)
    expect(code).toBe(1)
    expect(stderr).toBe(`Error: ${'x'.repeat(SIZE)}\nthe end of the error\n`)
    expect(stdout.endsWith('the end of the report\n')).toBe(true)
  }, 30_000)

  // Shows that a reader like this one notices. Elsewhere Node writes to a pipe synchronously.
  it.skipIf(process.platform !== 'darwin')('and is cut off when it is written as usual', async () => {
    const { code, stderr } = await run(runtime, 'bare')
    expect(code).toBe(1)
    expect(stderr.length).toBeLessThan(SIZE)
  }, 30_000)
})

describe('printNow', () => {
  const refuse = (code: string) => () => {
    throw Object.assign(new Error(code), { code })
  }
  const writes = () => vi.spyOn(fs, 'writeSync')
  afterEach(() => void vi.restoreAllMocks())

  it('goes on where a full pipe stopped it', () => {
    const taken: string[] = []
    const take = (count: number) => (_fd: number, data: unknown) => {
      taken.push(Buffer.from(data as Buffer).toString().slice(0, count))
      return count
    }
    const write = writes()
      .mockImplementationOnce(take(4))
      .mockImplementationOnce(refuse('EAGAIN'))
      .mockImplementationOnce(take(5))
    printNow('a message')
    expect(taken).toEqual(['a me', 'ssage'])
    expect(write.mock.calls.map(([fd]) => fd)).toEqual([2, 2, 2])
  })

  it('stops when the reader is gone, or takes nothing for half a minute', () => {
    const gone = writes().mockImplementation(refuse('EPIPE'))
    expect(() => printNow('a message')).not.toThrow()
    expect(gone).toHaveBeenCalledOnce()
    gone.mockClear().mockImplementation(refuse('EAGAIN'))
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(29_000).mockReturnValue(31_000)
    printNow('a message')
    expect(gone).toHaveBeenCalledTimes(2)
  })
})

describe('endRun', () => {
  it('waits for the report, once, and sets the code when the process ends', () => {
    const before = process.listeners('exit')
    endRun()
    endRun()
    expect(exitAfterFlush).toHaveBeenCalledExactlyOnceWith(1)
    const added = process.listeners('exit').filter((listener) => !before.includes(listener))
    expect(added).toHaveLength(1)
    const { exitCode } = process
    try {
      process.exitCode = 0
      added[0]!(0)
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = exitCode
      process.off('exit', added[0]!)
    }
  })
})
