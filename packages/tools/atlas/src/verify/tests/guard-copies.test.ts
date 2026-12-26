import { afterAll, expect, it, vi } from 'vitest'
import { loadRequestGuard, nativeEvents } from '../load-request-guard'

const own = { Event: globalThis.Event, EventTarget: globalThis.EventTarget }

afterAll(() => vi.unstubAllGlobals())

it('takes nothing for the own function of the runtime that was replaced before the guard loads', async () => {
  vi.stubGlobal('fetch', async () => new Response('from the mock'))
  vi.stubGlobal('Event', class {})
  vi.stubGlobal('EventTarget', class {})

  const { whileVerifying } = await loadRequestGuard()
  const answer = await whileVerifying({}, async () => (await fetch('http://localhost:1/profile')).text())

  expect(answer).toBe('from the mock')
  expect(nativeEvents).toEqual(own)
})
