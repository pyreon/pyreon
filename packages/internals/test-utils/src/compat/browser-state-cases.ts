/**
 * State that only the browser has (`_browserSignal`: a stored value, the window size) in a component of a layer, on a page
 * that the server rendered without it. A first value stays for good here (`useState`, `useRef`, `useMemo` with `[]`), so
 * it must be the real one.
 */
import { h as coreH, nativeCompat, type VNodeChild } from '@pyreon/core'
import { type Signal, signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'
import type { CompatLayer } from './layer'

export function browserStateCases(layer: CompatLayer): void {
  const { act, h, hydrate, useEffect, useLayoutEffect, useMemo, useRef, useState } = layer

  /** Hydrates `sent` with a component that calls `use` on the width of the window: 1200, and 0 for the server. */
  async function open(sent: string, use: (width: Signal<number>) => VNodeChild): Promise<{ text: string | null; reports: number }> {
    const width = _browserSignal(signal(1200), 0)
    const host = document.createElement('div')
    host.innerHTML = sent
    let reports = 0
    const stopListening = onHydrationMismatch(() => reports++)
    await act(() => hydrate(host, h(() => use(width), {})))
    stopListening()

    return { text: host.textContent, reports }
  }

  describe('browser state on a page of the server', () => {
    it('is the real one wherever a first value stays', async () => {
      const read: unknown[] = []
      await open('<p>x</p>', (width) => {
        const [first] = useState(() => width())
        const kept = useRef(width())
        const made = useMemo(() => width() / 2, [])
        read.push(first, kept.current, made)

        return h('p', null, 'x')
      })

      expect(read.slice(0, 3)).toEqual([1200, 1200, 600])
      expect(read).not.toContain(0)
    })

    it('is the real one in an effect', async () => {
      const read: unknown[] = []
      await open('<p>x</p>', (width) => {
        useLayoutEffect(() => {
          read.push(width())
        }, [])
        useEffect(() => {
          read.push(width())
        }, [])

        return h('p', null, 'x')
      })

      expect(read).toEqual([1200, 1200])
    })

    it('is no mismatch below a component of Pyreon and in an accessor', async () => {
      const page = await open('<div><b>0</b><i>0</i></div>', (width) =>
        h('div', null, h(nativeCompat(() => coreH('b', null, () => width())), {}), h('i', null, () => width())),
      )

      expect(page).toEqual({ text: '12001200', reports: 0 })
    })

    it('that the body shows is a mismatch, and the page is right', async () => {
      expect(await open('<p>0</p>', (width) => h('p', null, width()))).toEqual({ text: '1200', reports: 1 })
    })
  })
}
