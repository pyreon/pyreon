/**
 * A component whose generated class changes swaps it with the one effect of its
 * styled part. The element gets a class binding of its own only when the class
 * of the caller is live, so an ordinary component stays as small as it was.
 */
import { _rp, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { expect, it, vi } from 'vitest'
import { Button } from '../index'

const { made, counted } = vi.hoisted(() => {
  const made = { effects: 0 }
  const counted = async (original: () => Promise<Record<string, unknown>>) => {
    const real = await original()
    const names = ['renderEffect', '_renderBind'].filter((name) => name in real)
    const wrap = (fn: (...args: unknown[]) => unknown) => (...args: unknown[]) => {
      made.effects++

      return fn(...args)
    }

    return { ...real, ...Object.fromEntries(names.map((name) => [name, wrap(real[name] as never)])) }
  }

  return { made, counted }
})

vi.mock('@pyreon/reactivity', counted)
vi.mock('@pyreon/reactivity/internal', counted)

const effectsOf = (props: Record<string, unknown>): number => {
  const before = made.effects
  mount(h(PyreonUI as never, { theme }, h(Button as never, props as never, 'x')), document.createElement('div'))

  return made.effects - before
}

it('a rocketstyle component has a class binding only for a live class', () => {
  const word = signal('u1')
  const state = signal('primary')
  const plain = effectsOf({})
  expect(plain).toBeGreaterThan(0)
  expect(effectsOf({ class: 'u1' })).toBe(plain)
  expect(effectsOf({ state: _rp(() => state()), class: 'u1' })).toBe(plain)
  expect(effectsOf({ class: _rp(() => word()) })).toBe(plain + 1)
})
