/**
 * Held errors belong to the flush that held them.
 *
 * - A drain that itself throws (a throwing `equals` in a tier-1 refresh) still
 *   reports what that flush held, at once: before, the held error was left for
 *   the NEXT, unrelated write, which on a server is another request's.
 * - One error per watcher per flush: a binding that throws and writes what it
 *   reads re-runs (up to MAX_PASSES) but is reported once, not once per round.
 * - An error handler that throws does not lose the first error.
 * - Two loaded copies of the package keep separate held lists and depths.
 */
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _ownerTeardown } from '../batch'
import { computed } from '../computed'
import { effect, renderEffect, setErrorHandler } from '../effect'
import { signal } from '../signal'

const handled: string[] = []

afterEach(() => {
  setErrorHandler(() => {})
  handled.length = 0
})

const collect = () => setErrorHandler((e) => handled.push((e as Error).message))

describe('held errors belong to the flush that held them', () => {
  it('a drain that throws (a throwing `equals`) reports the held error now, not at the next unrelated write', () => {
    collect()
    const s = signal(0)
    const t = signal(0)
    const c = computed(() => t(), {
      equals: (a: number, b: number) => {
        if (b === 1) throw new Error('equals threw')

        return a === b
      },
    })
    effect(() => {
      c()
    })
    renderEffect(() => {
      if (s() === 1) throw new Error('binding A threw')
    })
    effect(() => {
      if (s() === 1) t.set(1)
    })
    // The first error of the flush reaches the writer; the drain's goes to the handler.
    expect(() => s.set(1)).toThrow('binding A threw')
    expect(handled).toEqual(['equals threw'])
    // An unrelated write afterwards (on a server: the next request) is clean.
    const u = signal(0)
    renderEffect(() => {
      u()
    })
    expect(() => u.set(1)).not.toThrow()
  })

  it('a binding that throws and writes what it reads is reported once per flush', () => {
    collect()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = signal(0)
    renderEffect(() => {
      const v = s()
      if (v > 0) {
        s.set(v + 1)
        throw new Error('self-writer ' + v)
      }
    })
    expect(() => s.set(1)).toThrow('self-writer 1')
    // Before: every round until MAX_PASSES went to the handler (32 errors).
    expect(handled).toEqual([])
    warn.mockRestore()
  })

  it('an error handler that throws does not lose the first error', () => {
    setErrorHandler(() => {
      throw new Error('handler threw')
    })
    const s = signal(0)
    for (const n of [1, 2, 3]) {
      renderEffect(() => {
        if (s() === 1) throw new Error('E' + n)
      })
    }
    expect(() => s.set(1)).toThrow('E1')
  })
})

describe('two loaded copies of the package', () => {
  it('keep their own held errors and teardown depth', async () => {
    // A second, independent module graph: the source copied elsewhere.
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-reactivity-copy-'))
    cpSync(resolve(__dirname, '..'), join(dir, 'src'), {
      recursive: true,
      filter: (p) => !p.includes('/tests'),
    })
    cpSync(resolve(__dirname, '../../package.json'), join(dir, 'package.json'))
    const env = process.env as Record<string, string | undefined>
    const prev = env.PYREON_SINGLE_INSTANCE
    env.PYREON_SINGLE_INSTANCE = 'silent'
    const B = await import(join(dir, 'src/index.ts'))
    const BI = await import(join(dir, 'src/internal.ts'))
    env.PYREON_SINGLE_INSTANCE = prev
    expect(B.signal).not.toBe(signal)

    // Copy B holds an error (its binding threw), then a later binding of the
    // same B flush makes copy A run an owner teardown that disposes the
    // thrower. Copy A's depth is not copy B's: B's error is still reported.
    // (Within ONE copy the same order drops it: the owner-removed rule.)
    const errorsB: string[] = []
    B.setErrorHandler((e: Error) => errorsB.push(e.message))
    const sb = B.signal(0)
    const disposeB = B.renderEffect(() => {
      if (sb() === 1) throw new Error('copy B')
    })
    const sa = signal(0)
    renderEffect(() => {
      if (sa() === 1) _ownerTeardown(() => disposeB())
    })
    B.renderEffect(() => {
      if (sb() === 1) sa.set(1)
    })
    expect(() => sb.set(1)).toThrow('copy B')
    // And copy A's next write is clean.
    expect(() => sa.set(2)).not.toThrow()
    void BI
  })
})
