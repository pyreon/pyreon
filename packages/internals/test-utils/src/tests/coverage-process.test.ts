import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { classifyCoverageExecution, describeProblem } from '../../../../../scripts/check-coverage'
import { captureCoverageProcess } from '../../../../../scripts/coverage-process'

const SUMMARY = `=============================== Coverage summary ===============================
Statements   : 100% ( 1/1 )
Branches     : 100% ( 1/1 )
Functions    : 100% ( 1/1 )
Lines        : 100% ( 1/1 )
================================================================================`

let dir: string
const pidFile = () => join(dir, 'pids.json')
const recordedPids = (): number[] =>
  existsSync(pidFile()) ? JSON.parse(readFileSync(pidFile(), 'utf8')) : []
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Outer failure guard also makes the old, unbounded implementation testable. */
async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('coverage deadline did not settle')), 8_000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function expectStopped(pids: number[]) {
  for (let i = 0; i < 40 && pids.some(alive); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  expect(pids.filter(alive), 'owned fixture processes survived the deadline').toEqual([])
}

// Private process groups survive a killed Vitest worker. These deliberately
// hostile fixtures must stop if that owner disappears, without reacting to
// their direct parent exiting (the inherited-pipe regression exercises that).
function ownedFixture(source: string, ownerPid: number | 'ownerPid' = process.pid): string {
  return `
    setInterval(() => {
      try { process.kill(${ownerPid}, 0); }
      catch (error) { if (error.code === 'ESRCH') process.exit(0); }
    }, 100).unref();
    ${source}
  `
}

function run(source: string, timeoutMs = 2_000) {
  return bounded(
    captureCoverageProcess(process.execPath, ['-e', ownedFixture(source)], {
      cwd: dir,
      env: process.env,
      timeoutMs,
    }),
  )
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-coverage-process-'))
})
afterEach(() => {
  // Also clean up when bisecting to the original TERM-only implementation.
  // PIDs come only from this test's private fixture directory.
  for (const pid of recordedPids()) {
    if (process.platform !== 'win32') {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        /* no owned group remains */
      }
    }
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* already exited */
    }
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('coverage process deadlines', () => {
  it('preserves both output streams and a successful exit', async () => {
    const result = await run("console.log('out'); console.error('err')")
    expect(result).toMatchObject({ code: 0, signal: null, timedOut: false })
    // Capturing both streams is the contract; ordering between them is not.
    expect(result.output).toContain('out')
    expect(result.output).toContain('err')
  })

  it('preserves a nonzero exit and spawn errors', async () => {
    expect(await run('process.exit(7)')).toMatchObject({ code: 7, timedOut: false })
    const missing = await bounded(
      captureCoverageProcess(join(dir, 'missing-command'), [], {
        cwd: dir,
        env: process.env,
        timeoutMs: 2_000,
      }),
    )
    expect(missing.error).toContain('ENOENT')
    expect(classifyCoverageExecution(missing, '@pyreon/fixture', 95)).toMatchObject({
      kind: 'unparseable',
      timedOut: false,
    })
  })

  it('stops a hostile detached fixture when its original owner dies', async () => {
    const source = ownedFixture(
      `
      process.on('SIGTERM', () => {});
      setInterval(() => {}, 1000);
    `,
      'ownerPid',
    )
    // Inject the real short-lived owner's PID inside that owner. The fixture
    // remains in a separate POSIX process group.
    const owner = spawn(
      process.execPath,
      [
        '-e',
        `
      const child = require('node:child_process').spawn(process.execPath,
        ['-e', 'const ownerPid = ' + process.pid + ';' + ${JSON.stringify(source)}],
        { detached: process.platform !== 'win32', stdio: 'ignore' });
      require('node:fs').writeFileSync(${JSON.stringify(pidFile())}, JSON.stringify([process.pid, child.pid]));
      setInterval(() => {}, 1000);
    `,
      ],
      { cwd: dir, stdio: 'ignore' },
    )
    try {
      for (let i = 0; i < 100 && !existsSync(pidFile()); i++) {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      const pids = recordedPids()
      expect(pids).toHaveLength(2)
      expect(pids.every(alive)).toBe(true)
      const exited = new Promise<void>((resolve) => owner.once('exit', () => resolve()))
      owner.kill('SIGKILL')
      await exited
      await expectStopped(pids)
    } finally {
      owner.kill('SIGKILL')
    }
  }, 12_000)

  it('forcibly terminates a child that ignores TERM', async () => {
    const result = await run(`
      require('node:fs').writeFileSync(${JSON.stringify(pidFile())}, JSON.stringify([process.pid]));
      process.on('SIGTERM', () => {});
      setInterval(() => {}, 1000);
    `)
    expect(result.timedOut).toBe(true)
    expect(recordedPids()).toHaveLength(1)
    await expectStopped(recordedPids())
  }, 12_000)

  it.skipIf(process.platform === 'win32')(
    'terminates descendants holding pipes after their parent exits',
    async () => {
      const descendant = `
      require('node:fs').writeFileSync(${JSON.stringify(join(dir, 'ready'))}, 'ready');
      process.on('SIGTERM', () => {});
      setInterval(() => {}, 1000);
    `
      const result = await run(`
      const fs = require('node:fs');
      const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(ownedFixture(descendant))}], {
        stdio: ['ignore', 'inherit', 'inherit']
      });
      fs.writeFileSync(${JSON.stringify(pidFile())}, JSON.stringify([process.pid, child.pid]));
      const ready = setInterval(() => {
        if (fs.existsSync(${JSON.stringify(join(dir, 'ready'))})) process.exit(0);
      }, 10);
    `)
      expect(result).toMatchObject({ code: 0, timedOut: true })
      expect(recordedPids()).toHaveLength(2)
      await expectStopped(recordedPids())
    },
    12_000,
  )

  it.skipIf(process.platform === 'win32')(
    'still escalates when TERM makes the parent close before its descendant',
    async () => {
      const descendant = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"
      const result = await run(`
        const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(ownedFixture(descendant))}], {
          stdio: 'ignore'
        });
        require('node:fs').writeFileSync(${JSON.stringify(pidFile())}, JSON.stringify([process.pid, child.pid]));
        setInterval(() => {}, 1000);
      `)
      expect(result.timedOut).toBe(true)
      expect(recordedPids()).toHaveLength(2)
      await expectStopped(recordedPids())
    },
    12_000,
  )
})

describe('incomplete coverage cannot pass', () => {
  it('rejects a printed summary from a child killed by a signal', () => {
    expect(
      classifyCoverageExecution(
        {
          output: SUMMARY,
          code: null,
          signal: 'SIGKILL',
          timedOut: false,
        },
        '@pyreon/fixture',
        95,
      ),
    ).toMatchObject({ kind: 'unparseable', timedOut: false })
  })

  it('rejects a printed 100% summary when the run timed out', () => {
    const execution = { output: SUMMARY, code: 0, signal: null, timedOut: true }
    expect(classifyCoverageExecution(execution, '@pyreon/fixture', 95)).toMatchObject({
      package: '@pyreon/fixture',
      kind: 'unparseable',
      timedOut: true,
    })
    expect(
      classifyCoverageExecution({ ...execution, timedOut: false }, '@pyreon/fixture', 95),
    ).toMatchObject({ statements: 100, pass: true })
  })
})

describe('what a failure record keeps of the output', () => {
  const stack = Array.from({ length: 20 }, (_, i) => `    at step${i} (file:///repo/node_modules/vite/dist/node/chunks/node.js:${i}:12)`)
  const recordOf = (output: string): string => {
    const ended = classifyCoverageExecution({ output, code: 1, signal: null, timedOut: false }, '@pyreon/fixture', 95)

    return describeProblem(ended as Parameters<typeof describeProblem>[0])
  }

  it('names the error of a vitest that dies at its start, whose stack is longer than the end that is kept', () => {
    const record = recordOf(
      ['failed to load config from /repo/vitest.config.ts', '', '\u001b[31m⎯⎯ Startup Error ⎯⎯\u001b[39m', 'Error: Build failed with 1 error:', '', '[UNRESOLVED_ENTRY] Cannot resolve entry module vitest.config.ts.', '', ...stack].join('\n'),
    )
    expect(record).toContain('      | Error: Build failed with 1 error:\n      | [UNRESOLVED_ENTRY] Cannot resolve entry module vitest.config.ts.\n      | …')
    expect(record).toContain('at step19 ')
  })

  it('names the first error, and takes none from a report line', () => {
    const record = recordOf([JSON.stringify({ message: 'TypeError: in a report' }), 'TypeError [ERR_X]: the first', stack[0], 'Error: the second', ...stack].join('\n'))
    expect(record).toContain('| TypeError [ERR_X]: the first\n      | …')
    expect(record).not.toContain('the second')
    expect(record).not.toContain('in a report')
  })

  it('repeats nothing that the end holds already', () => {
    expect(recordOf(['x'.repeat(900), 'Error: at the end'].join('\n')).match(/Error: at the end/g)).toHaveLength(1)
    expect(recordOf('Error: short')).toContain('      | Error: short')
  })
})
