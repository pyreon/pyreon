/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** Hooks in a tree. The expected texts are what React 19.3.1 and Preact 11.3 do. */
import type { VNode, VNodeChild } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import type { CompatLayer } from './layer'
import { stage } from './stage'

export function hookCases(layer: CompatLayer): void {
  const { act, cloneElement, createContext, forwardRef, h, useContext, useEffect, useEffectEvent, useImperativeHandle, useSyncExternalStore } = layer
  const { page, a, html, show } = stage(layer)

  describe('hooks in a tree', () => {
    it('useSyncExternalStore reads with the function of the last render', async () => {
      const listeners = new Set<() => void>()
      const store: Record<string, number> = { a: 1, b: 10 }
      const subscribe = (listener: () => void) => {
        listeners.add(listener)

        return () => void listeners.delete(listener)
      }
      const change = (name: string, value: number) => () => {
        store[name] = value
        for (const listener of [...listeners]) listener()
      }
      let bodies = 0
      const Row = ({ name }: { name: string }) => {
        bodies++

        return h('i', null, useSyncExternalStore(subscribe, () => store[name]))
      }
      const tree = await show([() => h(Row, { name: 'a' }), () => h(Row, { name: 'b' })])
      expect(html()).toBe('<i>10</i>')
      expect(listeners.size).toBe(1)

      await act(change('b', 11))
      expect([html(), bodies]).toEqual(['<i>11</i>', 3])
      // Nothing that it shows changed.
      await act(change('a', 2))
      expect(bodies).toBe(3)
      tree.unmount()
      expect(listeners.size).toBe(0)
    })

    it('useImperativeHandle fills an object and calls a function', async () => {
      const Field = forwardRef((props: { n: number }, ref) => {
        useImperativeHandle(ref, () => ({ n: props.n }), [props.n])

        return null
      })
      const object = { current: null as unknown }
      const given: unknown[] = []
      const call = (handle: unknown) => void given.push(handle)
      const view = (n: number, ref: unknown) => () => h(Field, { n, ref: ref as typeof object })
      await show([view(1, object), view(1, object), view(2, object), () => null], (i) => {
        expect(object.current).toEqual([{ n: 1 }, { n: 1 }, { n: 2 }, null][i])
      })
      await show([view(3, call), () => null])
      expect(given).toEqual([{ n: 3 }, null])
    })

    it('useEffectEvent calls the function of the last render', async () => {
      const calls = new Set<() => void>()
      const Chat = ({ theme }: { theme: string }) => {
        const connected = useEffectEvent(() => page.log.push(theme))
        useEffect(() => {
          calls.add(connected)
          connected()
        }, [])
        useEffect(() => void calls.add(connected))

        return null
      }
      await show([() => h(Chat, { theme: 'light' }), () => h(Chat, { theme: 'dark' })])
      for (const call of calls) call()
      // One function, and the effect ran once.
      expect(page.log).toEqual(['light', '|', 'dark'])
    })

    it('a Consumer calls its child with the value', async () => {
      const Theme = createContext('none')
      const consumer = (): VNodeChild =>
        h(Theme.Consumer, { children: (value: string) => h('i', null, value) })
      const view = (value: string) => () => h('p', null, consumer(), h(Theme.Provider, { value }, consumer()))
      await show([view('one'), view('two')])
      expect(page.el.querySelectorAll('i')).toHaveLength(2)
      expect(html()).toBe('<p><i>none</i><i>two</i></p>')
    })

    it('a context is its own Provider', async () => {
      const Theme = createContext('none')
      const Reader = () => h('i', null, useContext(Theme))
      Theme.displayName = 'Theme'
      expect([Theme.Provider, Theme.Provider.displayName]).toEqual([Theme, 'Theme'])
      const view = (value: string) => () => h(Theme, { value }, h(Reader), h(Theme.Provider, { value: 'inner' }, h(Reader)))
      await show([view('one'), view('two')], (i) => {
        expect(html()).toBe(`<i>${['one', 'two'][i]}</i><i>inner</i>`)
      })
    })
  })
  describe('cloneElement', () => {
    it('changes the props of a component and keeps its instance', async () => {
      const Clones = ({ child, name }: { child: VNode; name: string }) => cloneElement(child, { name })
      await show([() => h(Clones, { child: a('x'), name: 'y' }), () => h(Clones, { child: a('x'), name: 'z' })])
      expect(html()).toBe('<i>z1</i>')
      expect(page.log).toEqual(['+y1', '|'])
    })

    it('gives an element more props and other children', async () => {
      const one = h('p', { id: 'i', className: 'one' }, 'old')
      await show([
        () => cloneElement(one, { className: 'two' }),
        () => cloneElement(one, { title: 't' }, 'new', h('b', null, '!')),
      ], (i) => {
        const p = page.el.querySelector('p')!
        expect([p.id, p.className, p.title, p.innerHTML.replace(/<!--.*?-->/gs, '')]).toEqual(
          [['i', 'two', '', 'old'], ['i', 'one', 't', 'new<b>!</b>']][i],
        )
      })
    })
  })
}
