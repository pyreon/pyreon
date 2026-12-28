/**
 * A component of a React or Preact app that the framework mounts itself (a
 * page, a `lazy()` chunk, a slot). It may be written for Pyreon, so its body
 * runs once, until a prop changes that the body read, or it uses a hook of the
 * layer. The layers run this through the router and the others that mount one.
 */
import { _rp, ErrorBoundary, h, onMount, type VNodeChild } from '@pyreon/core'
import { effect, onCleanup, signal } from '@pyreon/reactivity'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compatElement, elementArgs, useState, wrapComponent } from '../compat'
import { mount } from '../index'

const jsx = (type: string, ...children: VNodeChild[]) => compatElement(wrapComponent, type, ...elementArgs(null, children))
const wait = () => new Promise((resolve) => setTimeout(resolve))

let box: HTMLElement
let runs: number
let end: () => void
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  runs = 0
  box = document.createElement('div')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  end()
  warn.mockRestore()
})

function given<P extends object>(body: (props: P) => VNodeChild, props: Record<string, unknown> = {}): void {
  const counted = (own: P): VNodeChild => {
    runs++

    return body(own)
  }
  end = mount(h(wrapComponent(counted, 24, undefined, true), props), box)
}

describe('a component that the framework mounts', () => {
  it('runs again when a prop changes that its body read', async () => {
    const name = signal('ann')
    given(({ value }: { value: string }) => jsx('p', value), { value: _rp(() => name()) })
    const node = box.querySelector('p')
    name.set('bob')
    await wait()
    expect([box.textContent, runs]).toEqual(['bob', 2])
    name.set('cat')
    await wait()
    expect([box.textContent, runs]).toEqual(['cat', 3])
    expect(box.querySelector('p')).toBe(node)
    expect(warn).not.toHaveBeenCalled()
  })

  it('runs once when what it returned reads the prop', async () => {
    const name = signal('ann')
    given((props: { value: string }) => jsx('p', () => props.value), { value: _rp(() => name()) })
    name.set('bob')
    await wait()
    expect([box.textContent, runs]).toEqual(['bob', 1])
  })

  it('runs once for a signal that its body read', async () => {
    const name = signal('ann')
    given(() => jsx('p', name()))
    name.set('bob')
    await wait()
    expect([box.textContent, runs]).toEqual(['ann', 1])
  })

  it('has not changed when a prop is only made anew, and has when its content is another', async () => {
    const [size, color] = [signal(1), signal('red')]
    given(({ look, size: wide }: { look: { color: string }; size: number }) => jsx('p', `${look.color} ${wide}`), {
      look: _rp(() => ({ color: color() })),
      size: _rp(() => size()),
    })
    await wait()
    expect(runs).toBe(1)
    color.set('blue')
    await wait()
    expect([box.textContent, runs]).toEqual(['blue 1', 2])
  })

  it.each([0, 1])('warns that a signal of its body starts over, when it made one (%i)', async (made) => {
    const name = signal('ann')
    // A write to another signal is no new one.
    const last = signal('')
    given(
      ({ value }: { value: string }) => {
        last.set(value)
        const own = made ? signal(value) : last

        return jsx('p', own.peek())
      },
      { value: _rp(() => name()) },
    )
    name.set('bob')
    await wait()
    expect([box.textContent, runs]).toEqual(['bob', 2])
    expect(warn).toHaveBeenCalledTimes(made)
    if (made) expect(String(warn.mock.calls[0]?.[0])).toContain('the prop "value"')
  })

  it.each<[string, (log: string[]) => void]>([
    ['an effect', (log) => void effect(() => onCleanup(() => log.push('end')))],
    ['a cleanup', (log) => onCleanup(() => log.push('end'))],
    ['a hook of Pyreon', (log) => onMount(() => () => log.push('end'))],
  ])('runs once when its body has set up %s, which lives until it goes', async (_, setUp) => {
    const log: string[] = []
    const name = signal('ann')
    given(
      ({ value }: { value: string }) => {
        setUp(log)

        return jsx('p', value)
      },
      { value: _rp(() => name()) },
    )
    name.set('bob')
    await wait()
    expect([box.textContent, runs, log]).toEqual(['ann', 1, []])
    end()
    expect(log).toEqual(['end'])
  })

  it('follows the rule of the layer from its first hook on', async () => {
    const count = signal(0)
    let set!: (name: string) => void
    given(() => {
      const [name, setName] = useState('ann')
      set = setName

      return jsx('p', `${name} ${count()}`)
    })
    count.set(1)
    await wait()
    expect([box.textContent, runs]).toEqual(['ann 1', 2])
    set('bob')
    await wait()
    expect([box.textContent, runs]).toEqual(['bob 1', 3])
  })

  it('ends what its body has set up when the body throws', async () => {
    const errors = spyOnErrors()
    const count = signal(0)
    const seen: number[] = []
    const Broken = wrapComponent(
      () => {
        effect(() => void seen.push(count()))
        throw new Error('broken')
      },
      24,
      undefined,
      true,
    )
    end = mount(h(ErrorBoundary, { fallback: () => 'sorry', children: h(Broken, {}) }), box)
    expect([box.textContent, seen]).toEqual(['sorry', [0]])
    count.set(1)
    await wait()
    expect(seen).toEqual([0])
    errors.mockRestore()
  })

  it('leaves the counter of the devtools in place, and it hears of each signal', () => {
    const counts = globalThis as { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }
    const before = counts.__pyreon_count__
    const heard: string[] = []
    const count = (name: string) => void heard.push(name)
    counts.__pyreon_count__ = count
    try {
      given(() => jsx('p', signal('ann').peek()))
      expect(counts.__pyreon_count__).toBe(count)
      expect(heard.filter((name) => name === 'reactivity.signalCreate')).toHaveLength(1)
      delete counts.__pyreon_count__
      end()
      given(() => jsx('p', signal('bob').peek()))
      expect('__pyreon_count__' in counts).toBe(false)
    } finally {
      if (before) counts.__pyreon_count__ = before
    }
  })
})
