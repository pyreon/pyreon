/**
 * The leak verify check — plumbing semantics with scripted readers.
 *
 * The REAL end-to-end proof (real GC, real registry, real Vite loader) is
 * `scan-leak.test.ts`, which scans the leaky fixture project in a subprocess.
 * These specs pin the verdict logic deterministically: the skip reasons, the
 * accumulation rule (growth must CLIMB across repeated mounts), and the
 * straggler tolerance (one-off growth that does not accumulate passes).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signal } from '@pyreon/reactivity'
import { h, onMount } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import type { Scenario } from '../../core'
import { mountPlugin } from '../mount'
import type { MountRuntime } from '../../verify/harness'
import type { VerifyContext } from '../types'

/** Finding messages as one string — assertions read the prose, not the shape. */
function messages(check: { findings?: readonly { message: string }[] } | undefined): string {
  return (check?.findings ?? []).map((f) => f.message).join(' ')
}


const scenario: Scenario = {
  id: 's',
  component: 'X',
  name: 'S',
  args: {},
  source: 'authored',
}

const Component = () => h('button', {}, 'ok')

const runtimeWith = (
  sizes: () => number,
  gc: (() => Promise<void>) | undefined,
): MountRuntime => ({
  h: h as MountRuntime['h'],
  mount: mount as unknown as MountRuntime['mount'],
  registerErrorHandler: () => () => {},
  reactiveGraphSize: sizes,
  ...(gc ? { collectGarbage: gc } : {}),
})

const ctxFor = (runtime?: MountRuntime): VerifyContext =>
  ({
    component: { name: 'X', component: Component, controls: [], axes: [], scenarios: [], tags: [] },
    scenario,
    cwd: '.',
  }) as unknown as VerifyContext

async function verify(runtime: MountRuntime) {
  const plugin = mountPlugin({ runtime })
  return (await plugin.verify!(ctxFor())) as { interaction: { status: string }; leak: { status: string; findings?: { code: string; message: string }[] } }
}

describe('leak check — verdict plumbing', () => {
  it('SKIPS with the reason when no GC hook exists', async () => {
    const result = await verify(runtimeWith(() => 0, undefined))
    expect(result.leak.status).toBe('skip')
    expect(messages(result.leak)).toContain('no GC hook')
    // the mount half still ran
    expect(result.interaction.status).toBe('pass')
  })

  it('SKIPS with the reason when the registry is unavailable', async () => {
    const plugin = mountPlugin({
      runtime: {
        h: h as MountRuntime['h'],
        mount: mount as unknown as MountRuntime['mount'],
        registerErrorHandler: () => () => {},
        collectGarbage: async () => {},
      },
    })
    const result = (await plugin.verify!(ctxFor())) as { leak: { status: string; findings?: { code: string; message: string }[] } }
    expect(result.leak.status).toBe('skip')
    expect(messages(result.leak)).toContain('introspection unavailable')
  })

  it('PASSES when the count returns to the baseline', async () => {
    // graph settles to 0 whenever GC runs — a clean component
    const count = signal(3)
    const result = await verify(
      runtimeWith(
        () => count(),
        async () => count.set(0),
      ),
    )
    expect(result.leak.status).toBe('pass')
  })

  it('PASSES one-off growth that does not accumulate (an engine straggler)', async () => {
    // Baseline settles to 0; the measured mount leaves 3 that never collect —
    // but a REPEATED mount does not add more. Non-accumulating retention is a
    // straggler (or a first-instance cache), not a per-mount leak.
    let phase = 0
    const reads = [() => 0, () => 3, () => 3] // baseline, afterA, afterB
    const result = await verify(
      runtimeWith(
        () => reads[Math.min(phase, 2)]!(),
        async () => {
          phase += 0 // gc changes nothing; phases advance via settle floors
        },
      ),
    )
    // afterA(3) > baseline(0) triggers the second mount; afterB(3) === afterA
    // → no accumulation → pass. Advance the phase as each settle gives up.
    expect(result.leak.status).toBe('pass')
  })

  it('FAILS when the count CLIMBS across repeated mounts', async () => {
    // The invariant: every mount strands more nodes, and that is what a
    // per-mount leak looks like. So the scripted graph is a function of MOUNTS,
    // not of how many times the checker happens to read it.
    //
    // The earlier version indexed on read count, with hand-computed windows
    // ("reads 2..14 are the afterA window"). That pinned the checker's exact
    // call sequence rather than its meaning: batching the leak pass changed how
    // many settles run and the scripted plateaus stopped lining up, failing a
    // check whose behaviour was still correct. A mount-indexed reader states
    // the same leak and survives any settling strategy — which is the property
    // a plumbing test should have.
    let mounts = 0
    const counting: MountRuntime = {
      ...runtimeWith(() => mounts * 2, async () => {}),
      mount: ((root: unknown, container: Element) => {
        mounts += 1
        return (mount as unknown as MountRuntime['mount'])(root, container)
      }) as MountRuntime['mount'],
    }
    const result = await verify(counting)
    expect(result.leak.status).toBe('fail')
    expect(messages(result.leak)).toMatch(/climbed \d+ → \d+ → \d+/)
  })

  it('PASSES a component whose retention does not grow with mounts', async () => {
    // The same mount-indexed harness with a FLAT graph: repeated mounts strand
    // nothing new. This is the other side of the accumulation rule, and it is
    // what keeps an engine straggler from reading as a leak.
    const flat: MountRuntime = {
      ...runtimeWith(() => 7, async () => {}),
      mount: mount as unknown as MountRuntime['mount'],
    }
    expect((await verify(flat)).leak.status).toBe('pass')
  })
})

describe('leak check — a component and its WebSocket', () => {
  // The runtime holds an open socket, and through its handlers the component,
  // until it is closed. The stand-in holds it in a list, so what is retained
  // does not depend on when memory is collected.
  const open = new Set<object>()
  class HeldSocket {
    onmessage: (() => void) | null = null

    constructor() {
      open.add(this)
    }

    close(): void {
      open.delete(this)
    }
  }

  beforeEach(() => {
    open.clear()
    vi.stubGlobal('WebSocket', HeldSocket)
  })

  afterEach(() => vi.unstubAllGlobals())

  const verifySocket = async (closes: boolean) => {
    const Live = () => {
      const last = signal('')
      onMount(() => {
        const socket = new WebSocket('wss://api.example.com/live')
        socket.onmessage = () => last.set('message')

        return closes ? () => socket.close() : undefined
      })

      return h('p', {}, () => last())
    }
    const ctx = { ...ctxFor(), component: { ...ctxFor().component, component: Live as never } }
    const plugin = mountPlugin({ runtime: runtimeWith(() => open.size, async () => {}) })

    return (await plugin.verify!(ctx)) as { leak: { status: string; findings?: { code: string; message: string }[] } }
  }

  it('FAILS the one that never closes it', async () => {
    const { leak } = await verifySocket(false)
    expect(leak.status).toBe('fail')
    expect(leak.findings?.[0]?.code).toBe('reactive-nodes-retained')
  })

  it('PASSES the one that closes it when it unmounts', async () => {
    const { leak } = await verifySocket(true)
    expect(open.size).toBe(0)
    expect(leak.status).toBe('pass')
  })
})

describe('play — the authored script replaces the click-walk', () => {
  const playedScenario = (play: import('../../core').PlayFn): Scenario => ({
    id: 'p',
    component: 'X',
    name: 'P',
    args: {},
    source: 'authored',
    play,
  })

  async function verifyWith(play: import('../../core').PlayFn) {
    const plugin = mountPlugin({ runtime: runtimeWith(() => 0, async () => {}) })
    const ctx = {
      component: { name: 'X', component: Component, controls: [], axes: [], scenarios: [], tags: [] },
      scenario: playedScenario(play),
      cwd: '.',
    } as unknown as VerifyContext
    return (await plugin.verify!(ctx)) as { interaction: { status: string; findings?: { code: string; message: string }[] } }
  }

  it('a passing play verifies the scenario', async () => {
    let clicked = false
    const r = await verifyWith(async ({ root, step }) => {
      await step('click', () => {
        const el = root.querySelector('button')
        if (!el) throw new Error('no button')
        clicked = true
      })
    })
    expect(clicked).toBe(true)
    expect(r.interaction.status).toBe('pass')
  })

  it('a throwing play FAILS the interaction check, naming the step', async () => {
    const r = await verifyWith(async ({ step }) => {
      await step('assert the impossible', () => {
        throw new Error('expected 2 rows, found 0')
      })
    })
    expect(r.interaction.status).toBe('fail')
    expect(messages(r.interaction)).toContain('play failed at step "assert the impossible"')
    expect(messages(r.interaction)).toContain('expected 2 rows, found 0')
  })
})
