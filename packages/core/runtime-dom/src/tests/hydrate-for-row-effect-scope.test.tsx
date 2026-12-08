/**
 * A `<For>` row callback owns the `effect()`s it creates (#3903) — and that
 * must hold for rows ADOPTED from server HTML exactly as for client-mounted
 * rows. Hydration adopts rows through its own path, which used to call the
 * row callback without the per-row collector scope, so an effect created in
 * the callback of a server-rendered list kept running after its row was
 * removed.
 */
import { For, h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot } from '../index'

const g = globalThis as { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }
let counts: Record<string, number>
let prevSink: typeof g.__pyreon_count__

beforeEach(() => {
  counts = {}
  prevSink = g.__pyreon_count__
  g.__pyreon_count__ = (name, n = 1) => {
    counts[name] = (counts[name] ?? 0) + n
  }
})

afterEach(() => {
  g.__pyreon_count__ = prevSink
  document.body.innerHTML = ''
})

// Locks `<For>` row adoption during hydration (`runRowCallback`'s per-row
// effect scope), not `mountReactive`; the reactive-boundary cleanup paths are
// locked in `mountreactive-cleanup-paths.test.ts`.
describe('<For> row adoption during hydration: row callbacks own their effects', () => {
  it('a removed hydrated row stops running its effect, and dispose stops the rest', async () => {
    const tick = signal(0)
    let runs = 0
    // SSR renders the SAME markup without the effect — an effect created during
    // renderToString has no owner either and would pollute the run count.
    const app = (each: () => number[], withEffect: boolean) =>
      h(
        'ul',
        null,
        h(For, {
          each,
          by: (x: number) => x,
          children: (x: number) => {
            if (withEffect)
              effect(() => {
                tick()
                runs++
              })

            return h('li', null, String(x))
          },
        }),
      )
    const html = await renderToString(app(() => [1, 2], false) as never)
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)
    const firstLi = host.querySelector('li')

    const list = signal([1, 2])
    const dispose = hydrateRoot(host, app(() => list(), true))
    // Precondition: the rows were ADOPTED (not re-rendered fresh).
    expect(counts['runtime.mountFor.hydrateAdopt'] ?? 0).toBe(1)
    expect(host.querySelector('li')).toBe(firstLi)

    list.set([1])
    runs = 0
    tick.set(1)
    expect(runs).toBe(1)

    dispose()
    runs = 0
    tick.set(2)
    expect(runs).toBe(0)
  })

  it('an adopted row callback that throws stops its own effects; the rows before it keep theirs', async () => {
    const tick = signal(0)
    let runs = 0
    const app = (each: () => number[], live: boolean) =>
      h(
        'ul',
        null,
        h(For, {
          each,
          by: (x: number) => x,
          children: (x: number) => {
            if (live) {
              effect(() => {
                tick()
                runs++
              })
              if (x === 2) throw new Error('row 2 fails')
            }

            return h('li', null, String(x))
          },
        }),
      )
    const html = await renderToString(app(() => [1, 2], false) as never)
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.appendChild(host)

    // hydrateRoot does not rethrow a row callback's error: the throw escapes the
    // list's effect, which reports it as an unhandled effect error, and
    // hydrateRoot returns a working disposer. Any throw out of hydrateRoot fails
    // this test.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    let dispose: () => void
    let reported: string[][]
    try {
      dispose = hydrateRoot(host, app(() => [1, 2], true))
      reported = quiet.mock.calls.map((args) => args.map((a) => (a instanceof Error ? a.message : String(a))))
    } finally {
      quiet.mockRestore()
    }
    expect(reported).toEqual([['[pyreon] Unhandled effect error:', 'row 2 fails']])
    // The rows went through adoption (row-plan replay), and the throw aborted it
    // before the list recorded a completed adoption.
    expect(counts['runtime.hydrate.rowReplay']).toBe(1)
    expect(counts['runtime.mountFor.hydrateAdopt']).toBeUndefined()

    runs = 0
    tick.set(1)
    // Row 1 was adopted and keeps its effect; row 2's half-filled collector was
    // stopped with the throw, so its effect never runs again.
    expect(runs).toBe(1)

    dispose()
    runs = 0
    tick.set(2)
    expect(runs).toBe(0)
  })
})
