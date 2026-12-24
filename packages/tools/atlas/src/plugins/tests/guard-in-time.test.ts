import { h } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent } from '../../auto'
import { type ComponentIntelligence, makeScenario } from '../../core'
import * as guard from '../../verify/load-request-guard'
import { mountPlugin, releaseVerifyDom } from '../mount'
import { ssrParityPlugin } from '../ssr-parity'
import type { AtlasPlugin } from '../types'

const real = guard.loadRequestGuard
const load = vi.spyOn(guard, 'loadRequestGuard')

const PLUGINS: Record<string, () => AtlasPlugin> = {
  mount: () => mountPlugin(),
  'ssr-parity': () =>
    ssrParityPlugin({ runtime: { h, mount, renderToString, hydrateRoot, onHydrationMismatch } as never }),
}

/** A component that sends a request, and how often it ran. */
function probe(): { component: ComponentIntelligence; runs: () => number } {
  let runs = 0
  const Probe = (): unknown => {
    runs++
    void fetch('http://localhost:1/profile').catch(() => undefined)

    return h('p', null, 'Profile')
  }

  return { component: defineComponent('Probe', { component: Probe as never }), runs: () => runs }
}

const verify = (plugin: AtlasPlugin, component: ComponentIntelligence) =>
  plugin.verify!({
    scenario: makeScenario({ component: 'Probe', name: 'probe', args: {}, source: 'authored' }),
    component,
  })

// The first check of a scan is the one that has no DOM yet.
beforeEach(() => releaseVerifyDom())
afterAll(() => releaseVerifyDom())

it('two checks that start together both wait for the guard', async () => {
  load.mockImplementation(async () => {
    await new Promise((done) => setTimeout(done, 50))

    return real()
  })
  const first = probe()
  const second = probe()
  const checks = [verify(PLUGINS.mount!(), first.component), verify(PLUGINS['ssr-parity']!(), second.component)]
  await new Promise((done) => setTimeout(done, 20))
  expect([first.runs(), second.runs()]).toEqual([0, 0])

  const [mounted, parity] = await Promise.all(checks)
  const codes = (check: { findings?: readonly { code: string }[] } | undefined) => check?.findings?.map(({ code }) => code)
  expect(first.runs()).toBeGreaterThan(0)
  expect(second.runs()).toBeGreaterThan(0)
  expect(codes(mounted!.interaction)).toContain('requests-suppressed')
  expect(codes(parity!.ssrParity)).toContain('requests-suppressed')
})

it.each(Object.keys(PLUGINS))('the %s check fails when the guard does not load, and runs no component', async (name) => {
  load.mockRejectedValue(new Error('no guard'))
  const { component, runs } = probe()
  await expect(verify(PLUGINS[name]!(), component)).rejects.toThrow('no guard')
  expect(runs()).toBe(0)
})
