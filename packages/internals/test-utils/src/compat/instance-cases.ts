/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/**
 * A component stays the same component when its parent renders again (#5249):
 * its state, its effects and its DOM nodes are kept. The parent's render used
 * to throw the whole subtree away and make it anew.
 *
 * What the cases expect is what React 19.3.1 does with the same code, unless
 * a comment says otherwise. The machinery is `compat-instance.ts` in
 * `@pyreon/runtime-dom`; every compat layer whose components run again uses it.
 */
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { describe, expect, it, vi } from 'vitest'
import { spyOnErrors } from '../reported-errors'
import type { CompatLayer } from './layer'
import { type NamedProps, type Setter, stage } from './stage'

export function instanceCases(layer: CompatLayer): void {
  const { act, createContext, Fragment, h, memo, root, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } = layer
  const { page, a, b, div, html, show } = stage(layer)

  describe('which component stays when the children change', () => {
    it.each<[string, (() => VNodeChild)[], string[], string]>([
      ['the same type', [() => div(a()), () => div(a('z'))], ['a1', 'z1'], '+a1 |'],
      ['another type', [() => div(a()), () => div(b()), () => div(a())], ['a1', 'b2', 'a3'], '+a1 | -a1 +b2 | -b2 +a3'],
      ['another type before a sibling', [() => div(a(), a('s')), () => div(b(), a('s'))], ['a1s2', 'b3s2'], '+a1 +s2 | -a1 +b3'],
      ['false holds its place', [
        () => div(false, a('old')),
        () => div(a('new'), a('old')),
        () => div(null, a('old')),
      ], ['old1', 'new2old1', 'old1'], '+old1 | +new2 | -new2'],
      ['a list without keys grows at the front', [() => div([a('x')]), () => div([a('n'), a('x')])], ['x1', 'n1x2'], '+x1 | +x2'],
      ['a list with keys grows at the front', [
        () => div([a('x', 'x')]),
        () => div([a('n', 'n'), a('x', 'x')]),
      ], ['x1', 'n2x1'], '+x1 | +n2'],
      ['a list with keys turns round', [
        () => div([a('x', 'x'), a('y', 'y'), a('z', 'z')]),
        () => div([a('z', 'z'), a('y', 'y'), a('x', 'x')]),
      ], ['x1y2z3', 'z3y2x1'], '+x1 +y2 +z3 |'],
      ['a list with keys loses its first', [
        () => div([a('x', 'x'), a('y', 'y')]),
        () => div([a('y', 'y')]),
      ], ['x1y2', 'y2'], '+x1 +y2 | -x1'],
      ['another key', [() => div(a('a', '1')), () => div(a('a', '2'))], ['a1', 'a2'], '+a1 | -a1 +a2'],
      ['a key appears', [() => div(a()), () => div(a('a', '1'))], ['a1', 'a2'], '+a1 | -a1 +a2'],
      ['a child with a key moves among others', [
        () => div(a('k', 'k'), a('u')),
        () => div(a('u'), a('k', 'k')),
      ], ['k1u2', 'u3k1'], '+k1 +u2 | -u2 +u3'],
      ['another element around it', [() => div(h('p', null, a())), () => div(h('b', null, a()))], ['a1', 'a2'], '+a1 | -a1 +a2'],
      ['another type at the root', [() => a(), () => b(), () => a()], ['a1', 'b2', 'a3'], '+a1 | -a1 +b2 | -b2 +a3'],
      ['a fragment appears around it', [() => div(a('x')), () => div(h(Fragment, null, a('x')))], ['x1', 'x1'], '+x1 |'],
      ['a fragment appears around it, in a list', [
        () => div(a('s'), a('x')),
        () => div(a('s'), h(Fragment, null, a('x'))),
      ], ['s1x2', 's1x3'], '+s1 +x2 | -x2 +x3'],
      ['a text becomes a component', [() => div('t', a('s')), () => div(a('n'), a('s'))], ['ts1', 'n2s1'], '+s1 | +n2'],
      ['nothing becomes a component', [() => null, () => a(), () => false], ['', 'a1', ''], '| +a1 | -a1'],
    ])('%s', async (_what, views, texts, effects) => {
      const seen: string[] = []
      await show(views, () => seen.push(page.el.textContent!))
      expect(seen).toEqual(texts)
      expect(page.log.join(' ')).toBe(effects)
    })

    it('the DOM nodes stay too, with what the user did to them', async () => {
      let input!: HTMLInputElement
      let rows!: Element[]
      const view = (n: number, names: string[]) => () =>
        div(`n ${n}`, h('input', null), h('ul', null, names.map((name) => h('li', { key: name }, name))))
      await show([view(0, ['x', 'y', 'z']), view(1, ['z', 'new', 'x'])], (i) => {
        if (i === 0) {
          input = page.el.querySelector('input')!
          input.value = 'typed'
          input.focus()
          rows = [...page.el.querySelectorAll('li')]
        }
      })
      expect(html()).toBe('<div>n 1<input><ul><li>z</li><li>new</li><li>x</li></ul></div>')
      expect(page.el.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
      expect(document.activeElement).toBe(input)
      const now = [...page.el.querySelectorAll('li')]
      expect([now[0], now[2]]).toEqual([rows[2], rows[0]])
    })
  })

  describe('what an update does', () => {
    it('changes props of an element in place: set, changed, removed', async () => {
      await show([
        () => h('p', { className: 'one', title: 't', style: { color: 'red' } }),
        () => h('p', { className: 'two', id: 'i', style: { color: 'blue' } }),
      ])
      const p = page.el.querySelector('p')!
      expect([p.className, p.id, p.hasAttribute('title'), p.style.color]).toEqual(['two', 'i', false, 'blue'])
    })

    it('a handler is the one of the last render', async () => {
      const App = () => {
        const [n, setN] = useState(0)

        return h('button', { onClick: () => setN(n + 1) }, String(n))
      }
      await act(() => root(page.el).render(h(App)))
      const button = page.el.querySelector('button')!
      for (let i = 0; i < 3; i++) await act(() => button.click())
      expect(button.textContent).toBe('3')
    })

    it('a controlled field shows its state', async () => {
      const App = () => {
        const [text, setText] = useState('a')

        return h('input', {
          value: text,
          onChange: (e: Event) => setText((e.target as HTMLInputElement).value.toUpperCase()),
        })
      }
      await act(() => root(page.el).render(h(App)))
      const input = page.el.querySelector('input')!
      // The setter of the prototype, as a real key press: React watches the element's own.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'ab')
      await act(() => void input.dispatchEvent(new Event('input', { bubbles: true })))
      expect(input.value).toBe('AB')
    })

    // Writing it again would take the dot from a number field with "1." in it.
    it('a field with the text of its state is not written again', async () => {
      const App = () => {
        const [text, setText] = useState('a')

        return h('input', { value: text, onChange: (e: Event) => setText((e.target as HTMLInputElement).value) })
      }
      const written = vi.spyOn(HTMLInputElement.prototype, 'value', 'set')
      await act(() => root(page.el).render(h(App)))
      const input = page.el.querySelector('input')!
      written.mockClear()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'ab')
      await act(() => void input.dispatchEvent(new Event('input', { bubbles: true })))
      expect(written).toHaveBeenCalledTimes(1)
      written.mockRestore()
    })

    it('a select shows its value once its options are there', async () => {
      const options = (names: string[]) => names.map((name) => h('option', { key: name, value: name }, name))
      await show([
        () => h('select', { value: 'a' }, options(['a', 'b'])),
        () => h('select', { value: 'c' }, options(['a', 'b', 'c'])),
      ])
      expect(page.el.querySelector('select')!.value).toBe('c')
    })

    it('children run their effects before parents, and a cleanup runs before the next effect', async () => {
      const named = (name: string, child: VNodeChild): ComponentFn =>
        function Named() {
          const [n, setN] = useState(0)
          sets[name] = () => setN((c) => c + 1)
          useEffect(() => {
            page.log.push(`${name} effect`)

            return () => page.log.push(`${name} effect ends`)
          })
          useLayoutEffect(() => {
            page.log.push(`${name} layout`)

            return () => page.log.push(`${name} layout ends`)
          })

          return h('p', { title: String(n) }, child)
        }
      const sets: Record<string, () => void> = {}
      const Child = named('child', null)
      // The child is a new element on each render, so it renders with its parent.
      const Parent: ComponentFn = () => {
        const Inner = useRef(named('parent', null)).current as () => VNodeChild

        return [Inner(), h(Child)] as unknown as VNode
      }
      await act(() => root(page.el).render(h(Parent)))
      expect(page.log).toEqual(['child layout', 'parent layout', 'child effect', 'parent effect'])

      page.log = []
      await act(() => sets.parent!())
      expect(page.log).toEqual([
        'child layout ends', 'parent layout ends', 'child layout', 'parent layout',
        'child effect ends', 'parent effect ends', 'child effect', 'parent effect',
      ])
    })

    it('a ref gets its element once, and null when it goes', async () => {
      const box = vi.fn<(node: Element | null) => void>()
      await show([
        () => div('1', h('p', { ref: box })),
        () => div('2', h('p', { ref: box })),
        () => div('3'),
      ])
      expect(box.mock.calls.map(([node]) => node?.tagName ?? null)).toEqual(['P', null])
    })

    it('a state that goes back to what is shown asks for no render', async () => {
      let bodies = 0
      // Each render makes a new ref function: the old one is called with null, the
      // new one with the element. React runs the body a third time to find that out.
      const App = () => {
        bodies++
        const [node, setNode] = useState<Element | null>(null)

        return h('p', { ref: (x: Element | null) => setNode(x) }, node ? 'has it' : 'none')
      }
      await act(() => root(page.el).render(h(App)))
      expect(page.el.textContent).toBe('has it')
      expect(bodies).toBe(2)
    })

    it('an effect that sets state in every run does not hold the page up', async () => {
      let bodies = 0
      const App = () => {
        const [n, setN] = useState(0)
        bodies++
        useEffect(() => {
          // It ends at some time, so that a page that is held up fails and does not hang.
          if (n < 5000) setN(n + 1)
        })

        return h('p', null, n)
      }
      const tree = root(page.el)
      tree.render(h(App))
      for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 1))
      expect(bodies).toBeGreaterThan(1)
      expect(bodies).toBeLessThan(1000)
      tree.unmount()
    })

    it('stops a component that never settles, and says so', async () => {
      const error = spyOnErrors()
      let bodies = 0
      const App = () => {
        bodies++
        const [n, setN] = useState(0)
        useLayoutEffect(() => setN(n + 1))

        return h('p', null, 'x')
      }
      root(page.el).render(h(App))
      await new Promise((r) => setTimeout(r, 20))
      expect(bodies).toBeLessThan(60)
      expect(error.mock.calls.flat().join(' ')).toContain('[Pyreon]')
      error.mockRestore()
    })
  })

  describe('memo and context', () => {
    it('memo skips a render from above, not one of its own state', async () => {
      let bodies = 0
      let set!: Setter<number>
      const Inner = memo(({ name }: { name: string }) => {
        bodies++
        const [n, setN] = useState(0)
        set = setN

        return h('i', null, `${name}${n}`)
      })
      const inner = (name: string) => h(Inner as ComponentFn<NamedProps>, { name })
      await show([() => div('1', inner('a')), () => div('2', inner('a')), () => div('3', inner('b'))], (i) => {
        expect(bodies).toBe([1, 1, 2][i])
      })
      await act(() => set(5))
      expect(page.el.textContent).toBe('3b5')
      expect(bodies).toBe(3)
    })

    it('runs what it is asked to run after three renders of the parent, no more', async () => {
      const runs: Record<string, number> = {}
      const ran = (name: string) => void (runs[name] = (runs[name] ?? 0) + 1)
      const Value = (name: string): ComponentFn<{ value: number }> =>
        function Shown({ value }) {
          ran(name)

          return h('i', null, value)
        }
      const Plain = Value('plain')
      const Same = memo(Value('same props')) as typeof Plain
      const Changing = memo(Value('changing prop')) as typeof Plain
      const Never = memo(Value('areEqual says yes'), () => true) as typeof Plain
      const Element = Value('element of useMemo')
      let set!: Setter<number>
      const Own = memo((_: { value: number }) => {
        ran('own state')
        const [n, setN] = useState(0)
        set = setN

        return h('b', null, n)
      }) as unknown as typeof Plain
      let up!: Setter<number>
      const Parent = () => {
        const [count, setCount] = useState(0)
        up = setCount
        const kept = useMemo(() => h(Element, { value: 1 }), [])

        return h(
          'div',
          null,
          h(Plain, { value: 7 }),
          h(Same, { value: 7 }),
          h(Changing, { value: count }),
          h(Never, { value: count }),
          h(Own, { value: 7 }),
          kept,
        )
      }
      const tree = root(page.el)
      await act(() => tree.render(h(Parent)))
      await act(() => set(1))
      for (let i = 1; i <= 3; i++) await act(() => up(i))

      expect(runs).toEqual({
        plain: 4,
        'same props': 1,
        'changing prop': 4,
        'areEqual says yes': 1,
        'element of useMemo': 1,
        'own state': 2,
      })
      expect(html()).toBe('<div><i>7</i><i>7</i><i>3</i><i>0</i><b>1</b><i>1</i></div>')

      await act(() => set(2))
      expect(runs['own state']).toBe(3)
      expect(page.el.querySelector('b')?.textContent).toBe('2')
      tree.unmount()
    })

    it('a new context value reaches its readers through a memo, and nobody else', async () => {
      const Theme = createContext('light')
      const bodies: string[] = []
      const Reader = () => {
        bodies.push('reader')

        return h('i', null, useContext(Theme))
      }
      const Between = memo(() => {
        bodies.push('between')

        return h(Reader)
      })
      const view = (value: string) => () => h(Theme.Provider, { value }, h(Between as ComponentFn))
      await show([view('light'), view('dark')])
      expect(page.el.textContent).toBe('dark')
      expect(bodies).toEqual(['between', 'reader', 'reader'])
    })

    it('memo renders for its own state or a context that changes together with its parent, and with the new props', async () => {
      const Theme = createContext('light')
      const bodies: string[] = []
      let set!: Setter<number>
      let up!: Setter<number>
      const Kept = memo(
        ({ value }: { value: number }) => {
          const [n, setN] = useState(0)
          set = setN
          bodies.push(`${value} ${n} ${useContext(Theme)}`)

          return h('i', null, value, n, useContext(Theme))
        },
        () => true,
      )
      const Parent = () => {
        const [n, setN] = useState(0)
        up = setN

        return h(Theme.Provider, { value: n < 3 ? 'light' : 'dark' }, h(Kept, { value: n }))
      }
      await act(() => root(page.el).render(h(Parent)))
      await act(() => up(1))
      expect(bodies.splice(0)).toEqual(['0 0 light'])
      await act(() => {
        set(1)
        up(2)
      })
      expect(bodies.splice(0)).toEqual(['2 1 light'])
      await act(() => up(3))
      expect(bodies).toEqual(['3 1 dark'])
      expect(html()).toBe('<i>31dark</i>')
    })

    it('the inner provider wins, also after a change of the outer one', async () => {
      const Theme = createContext('none')
      const Reader = () => h('i', null, useContext(Theme))
      const view = (outer: string) => () =>
        h(Theme.Provider, { value: outer }, h(Reader), h(Theme.Provider, { value: 'inner' }, h(Reader)))
      await show([view('one'), view('two')])
      expect(html()).toBe('<i>two</i><i>inner</i>')
    })
  })

  describe('the end', () => {
    it('leaves nothing on the page, and a late set does nothing', async () => {
      const error = spyOnErrors()
      let set!: Setter<number>
      const App = () => {
        const [n, setN] = useState(0)
        set = setN

        return h(Fragment, null, String(n), a(), null)
      }
      const tree = root(page.el)
      await act(() => tree.render(h(App)))
      tree.unmount()
      expect(page.el.childNodes.length).toBe(0)
      await act(() => set(1))
      expect(page.el.childNodes.length).toBe(0)
      expect(page.log).toEqual(['+a1', '-a1'])
      expect(error).not.toHaveBeenCalled()
      error.mockRestore()
    })
  })
}
