/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** Components of a layer below components of Pyreon, on a server's page, and with signals. */
import type { ComponentFn, ErrorBoundary, VNode, VNodeChild } from '@pyreon/core'
import { For, Match, nativeCompat, onUnmount, Portal, Show, Switch } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { KeepAlive, Transition } from '@pyreon/runtime-dom'
import type { FunctionComponent } from '@pyreon/runtime-dom/compat'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { spyOnErrors } from '../reported-errors'
import type { CompatLayer } from './layer'
import { areSame, broken, type Setter, stage } from './stage'

/** What a layer has besides {@link CompatLayer} that the original does not make of the same parts. */
export interface PyreonParts {
  createPortal: (children: VNodeChild, target: Element) => VNodeChild
  ErrorBoundary: typeof ErrorBoundary
  Suspense: FunctionComponent<{ fallback?: VNodeChild; children?: VNodeChild }>
}

export function nativeCases(layer: CompatLayer & PyreonParts): void {
  const { act, createPortal, ErrorBoundary, h, hydrate, memo, root, Suspense, useEffect, useState } = layer
  const { page, a, div, html, show } = stage(layer)

  describe('a component keeps its instance below a component of Pyreon', () => {
    const Tab: ComponentFn = nativeCompat(((props: { open: () => boolean; children?: VNodeChild }) =>
      () => (props.open() ? props.children : null)) as unknown as ComponentFn)
    const target = document.createElement('section')

    it.each<[string, (n: number) => VNodeChild]>([
      ['<Show>', (n) => h(Show, { when: true }, a(`s${n}`))],
      ['the fallback of a <Show>', (n) => h(Show, { when: false, fallback: a(`s${n}`) }, 'x')],
      ['<Switch>', (n) => h(Switch, {}, h(Match, { when: false }, 'x'), h(Match, { when: true }, a(`s${n}`)))],
      ['<Suspense>', (n) => h(Suspense, { fallback: 'waits' }, a(`s${n}`))],
      ['<ErrorBoundary>', (n) => h(ErrorBoundary, { fallback: () => 'failed', children: a(`s${n}`) })],
      ['<Transition>', (n) => h(Transition, { name: 'fade', show: () => true, children: h('p', null, a(`s${n}`)) })],
      ['<KeepAlive>', (n) => h(KeepAlive, { active: () => true, children: a(`s${n}`) })],
      ['a portal', (n) => createPortal(a(`s${n}`), target)],
      ['a component that decides itself', (n) => h(Tab, { open: () => true }, a(`s${n}`))],
      ['two of them', (n) => h(Show, { when: true }, h(Suspense, { fallback: 'waits' }, div(a(`s${n}`))))],
    ])('%s', async (_what, view) => {
      target.textContent = ''
      const text = () => page.el.textContent! + target.textContent
      await show([() => div(view(0)), () => div(view(1)), () => div(view(2))], (i) => {
        expect(text()).toBe(`s${i}1`)
      })
      expect(page.log).toEqual(['+s01', '|', '|'])
    })

    describe.each<[string, (content: VNodeChild) => VNodeChild]>([
      ['createPortal', (content) => createPortal(content, target)],
      ['<Portal>', (children) => h(Portal as unknown as ComponentFn, { target, children })],
    ])('%s shows what its content is now', (_how, portal) => {
      it.each<[string, (() => VNodeChild)[], string[]]>([
        ['nothing, then an element', [() => null, () => a('k'), () => false, () => a('k')], ['', 'k2', '', 'k3']],
        ['an element, then nothing', [() => a('k'), () => null, () => a('k')], ['k2', '', 'k3']],
        ['a text, then another', [() => 'one', () => 'two', () => 3], ['one', 'two', '3']],
        ['a text, then an element', [() => 'one', () => a('k'), () => 'two'], ['one', 'k2', 'two']],
        ['a list that gets empty', [() => [a('k', 'k'), 'z'], () => [], () => [a('k', 'k')]], ['k2z', '', 'k3']],
        ['one that stays beside one that goes', [
          () => [a('k', 'k'), a('g', 'g')],
          () => [a('k', 'k'), null],
          () => [a('k', 'k'), 'z'],
        ], ['k2g3', 'k2', 'k2z']],
      ])('%s', async (_what, contents, texts) => {
        target.textContent = ''
        const seen: string[] = []
        const tree = await show(contents.map((content) => () => div(a('s'), portal(content()))), () => {
          expect(page.el.textContent).toBe('s1')
          seen.push(target.textContent!)
        })
        expect(seen).toEqual(texts)
        await act(() => tree.unmount())
        expect(target.textContent).toBe('')
      })
    })

    it('new props reach it', async () => {
      const Label = nativeCompat(((props: { text: string }) =>
        h('b', null, (() => props.text) as unknown as VNodeChild)) as unknown as ComponentFn)
      let node!: Element
      await show([() => div(h(Label, { text: 'one' })), () => div(h(Label, { text: 'two' }))], (i) => {
        if (i === 0) node = page.el.querySelector('b')!
      })
      expect(page.el.querySelector('b')).toBe(node)
      expect(node.textContent).toBe('two')
    })

    it('can read its props and call its handlers while it ends', async () => {
      const Dialog = nativeCompat(((props: { name: string; onClose: () => void }) => {
        onUnmount(() => {
          page.log.push(`${props.name} ends`)
          props.onClose()
        })

        return h('b', null, (() => props.name) as unknown as VNodeChild)
      }) as unknown as ComponentFn)
      const view = (name: string) => h(Dialog, { name, onClose: () => page.log.push(`${name} closes`) })
      await show([() => div(view('one')), () => div(view('two')), () => div('gone')])
      expect(page.log).toEqual(['|', '|', 'two ends', 'two closes'])
    })

    it('the error of a handler goes to the component that calls it', async () => {
      const error = new Error('not saved')
      let caught: unknown
      const Form = nativeCompat(((props: { onSave: () => void }) => {
        try {
          props.onSave()
        } catch (err) {
          caught = err
        }

        return null
      }) as unknown as ComponentFn)
      const onSave = () => {
        throw error
      }
      await show([() => h(Form, { onSave })])
      expect(caught).toBe(error)
    })

    it('is gone and new when the component of Pyreon takes it away and shows it again', async () => {
      const open = signal(true)
      await show([() => h(Tab, { open: () => open() }, a())])
      expect(page.el.textContent).toBe('a1')
      open.set(false)
      expect(page.el.textContent).toBe('')
      open.set(true)
      await act(() => {})
      expect(page.el.textContent).toBe('a2')
      expect(page.log).toEqual(['+a1', '-a1', '+a2'])
    })

    it('a row of <For> that a function makes is made again with that function, as before', async () => {
      const list = (n: number) => () =>
        h(For as unknown as ComponentFn, {
          each: () => ['x'],
          by: (row: string) => row,
          children: ((row: string) => a(`${row}${n}`)) as unknown as VNodeChild,
        })
      await show([list(0), list(1)])
      expect(page.el.textContent).toBe('x12')
    })
  })

  describe('signals of Pyreon in a body', () => {
    it('a signal that the body reads renders it again', async () => {
      const n = signal(1)
      let bodies = 0
      const App = () => {
        bodies++

        return h('p', null, String(n()))
      }
      const tree = root(page.el)
      tree.render(h(App))
      n.set(2)
      await act(() => {})
      expect(page.el.textContent).toBe('2')

      n.set(3)
      await act(() => {})
      expect(page.el.textContent).toBe('3')
      expect(bodies).toBe(3)

      tree.unmount()
      n.set(4)
      await act(() => {})
      expect(bodies).toBe(3)
    })

    it('also when memo skipped the last render from above', async () => {
      const n = signal(1)
      const Inner = memo(() => h('p', null, String(n())))
      await show([() => h(Inner), () => h(Inner)])
      n.set(2)
      await act(() => {})
      expect(page.el.textContent).toBe('2')
    })
  })

  describe('hydration', () => {
    it('takes over the nodes of the server, and the state works', async () => {
      const App = () => {
        const [n, setN] = useState(0)

        return div(h('button', { onClick: () => setN(n + 1) }, `n ${n}`), a(`c${n}`), 'text', null, [h('b', { key: 'b' }, 'x')])
      }
      page.el.innerHTML = await renderToString(h(App))
      const before = html()
      const nodes = [...page.el.querySelectorAll('*')]
      page.ids = 0
      await act(() => void hydrate(page.el, h(App)))
      expect(html()).toBe(before)
      expect(areSame(page.el.querySelectorAll('*'), nodes)).toBe(true)

      await act(() => page.el.querySelector('button')!.click())
      expect(areSame(page.el.querySelectorAll('*'), nodes)).toBe(true)
      expect(page.el.textContent).toBe('n 1c11textx')
    })
  })

  describe('elements that Pyreon gets from a function have the names of the layer', () => {
    const icon = (id: string) => h('b', { className: id, onDoubleClick: () => page.log.push(id) }, h('svg', { strokeWidth: 2 }))
    const views: [string, () => VNode, string][] = [
      ['a function child', () => div((() => icon('a')) as unknown as VNodeChild), 'a'],
      ['the rows of <For>', () => h(For as unknown as ComponentFn, { each: () => ['a', 'c'], by: (id: string) => id, children: icon }), 'ac'],
    ]
    const check = async (ids: string) => {
      const icons = [...page.el.querySelectorAll('b')]
      expect(icons.map((el) => el.outerHTML)).toEqual(
        [...ids].map((id) => `<b class="${id}"><svg stroke-width="2"></svg></b>`),
      )
      await act(() => icons.forEach((el) => el.dispatchEvent(new Event('dblclick', { bubbles: true }))))
      expect(page.log).toEqual([...ids])
    }

    it.each(views)('%s', async (_what, view, ids) => {
      await act(() => root(page.el).render(view()))
      await check(ids)
    })

    it.each(views)('%s, on a page of the server', async (_what, view, ids) => {
      page.el.innerHTML = await renderToString(view())
      const nodes = [...page.el.querySelectorAll('b')]
      await act(() => void hydrate(page.el, view()))
      expect(areSame(page.el.querySelectorAll('b'), nodes)).toBe(true)
      await check(ids)
    })
  })

  it('a server shows a class once, whatever it sets while it renders', async () => {
    const { Component } = layer
    let renders = 0
    class Sets extends Component<object, { n: number }> {
      override state = { n: 0 }

      override render() {
        if (renders++ < 5) this.setState({ n: renders })

        return h('p', null, this.state.n)
      }
    }
    expect(await renderToString(h(Sets, {}))).toBe('<p>0</p>')
    expect(renders).toBe(1)
  })

  describe('an error in a render', () => {
    it('goes to the error boundary', async () => {
      let set!: Setter<boolean>
      const Fails = () => {
        const [bad, setBad] = useState(false)
        set = setBad
        if (bad) broken('no')

        return 'fine'
      }
      await act(() =>
        root(page.el).render(
          h(ErrorBoundary, { fallback: (e) => `caught ${(e as Error).message}`, children: h(Fails) }),
        ))
      expect(page.el.textContent).toBe('fine')
      await act(() => set(true))
      expect(page.el.textContent).toBe('caught no')
    })

    it('stops nothing else on the page, also after the component had set a state', async () => {
      let fail!: Setter<number>
      let set!: Setter<number>
      const Fails = () => {
        const [n, setN] = useState(0)
        fail = setN
        if (n > 0) {
          setN(n + 1)
          broken('no')
        }

        return 'fine'
      }
      const Beside = () => {
        const [n, setN] = useState(0)
        set = setN

        return h('b', null, n)
      }
      const wall = h(ErrorBoundary, { fallback: () => 'caught', children: h(Fails) })
      await act(() => root(page.el).render(div(wall, h(Beside))))
      await act(() => fail(1))
      await act(() => set(1))
      expect(page.el.textContent).toBe('caught1')
      await act(() => set(2))
      expect(page.el.textContent).toBe('caught2')
    })

    it('lets the next one ask for the effects again', async () => {
      const errors = spyOnErrors()
      const mended = signal(false)
      let set!: Setter<number>
      const Page = () => {
        const [n, setN] = useState(0)
        set = setN
        useEffect(() => {
          page.log.push(`effect ${n}`)
        }, [n])
        if (n === 1 && !mended()) broken('no')

        return `page ${n}`
      }
      await act(() => root(page.el).render(h(Page)))
      await act(() => set(1))
      expect(page.el.textContent).toBe('page 0')
      await act(() => mended.set(true))
      expect(page.el.textContent).toBe('page 1')
      expect(page.log).toEqual(['effect 0', 'effect 1'])
      errors.mockRestore()
    })
  })
}
