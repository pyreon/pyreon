/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** Components of a layer below components of Pyreon, on a server's page, and with signals. */
import type { ComponentFn, ErrorBoundary, VNode, VNodeChild } from '@pyreon/core'
import {
  createContext,
  For,
  h as coreH,
  Match,
  nativeCompat,
  onMount,
  onUnmount,
  Portal,
  provide,
  Show,
  Switch,
  UserScope,
} from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { computed, effect, resetScope, signal } from '@pyreon/reactivity'
import { KeepAlive, mount, Transition } from '@pyreon/runtime-dom'
import type { FunctionComponent } from '@pyreon/runtime-dom/compat'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { spyOnErrors } from '../reported-errors'
import type { CompatLayer } from './layer'
import { compiled } from './compiled'
import { areSame, broken, type Setter, stage } from './stage'

/** What a layer has besides {@link CompatLayer} that the original does not make of the same parts. */
export interface PyreonParts {
  createPortal: (children: VNodeChild, target: Element) => VNodeChild
  ErrorBoundary: typeof ErrorBoundary
  Suspense: FunctionComponent<{ fallback?: VNodeChild; children?: VNodeChild }>
}

export function nativeCases(layer: CompatLayer & PyreonParts): void {
  const { act, createPortal, ErrorBoundary, h, hydrate, memo, root, Suspense, useEffect, useRef, useState } = layer
  const { page, a, div, html, show } = stage(layer)

  it('a ref and a layout effect find their element in the document, also inside an element of Pyreon', async () => {
    const { useLayoutEffect } = layer
    function Field({ name }: { name: string }): VNode {
      const input = useRef<HTMLInputElement>(null)
      const [ready, setReady] = useState(false)
      useLayoutEffect(() => {
        page.log.push(`${name} ${input.current?.isConnected}`)
        setReady(true)
      }, [])

      return h('input', { ref: input, title: `ready ${ready}` })
    }
    let stop!: () => void
    await act(() => {
      stop = mount(coreH('section', null, h(Field, { name: 'a' }), coreH('p', null, h(Field, { name: 'b' }))), page.el)
      page.log.push('mounted')
    })
    expect(page.log).toEqual(['a true', 'b true', 'mounted'])
    expect([...page.el.querySelectorAll('input')].map((input) => input.title)).toEqual(['ready true', 'ready true'])
    stop()
    expect(page.el.innerHTML).toBe('')
  })

  describe('a component keeps its instance below a component of Pyreon', () => {
    const Tab: ComponentFn = nativeCompat(((props: { open: () => boolean; children?: VNodeChild }) =>
      () => (props.open() ? props.children : null)) as unknown as ComponentFn)
    const Context = createContext(0)
    let setups = 0
    const Provider: ComponentFn = _showsChildren(nativeCompat(((props: { children?: VNodeChild }) => {
      setups++
      provide(Context, 1)

      return props.children ?? null
    }) as unknown as ComponentFn))
    const Peeks: ComponentFn = nativeCompat(((props: { children?: VNodeChild }) => {
      const first = props.children

      return h('b', { title: typeof first }, (() => props.children) as unknown as VNodeChild)
    }) as unknown as ComponentFn)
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
      ['a provider', (children) => h(Provider, { children })],
      ['a provider in a <Show>', (children) => h(Show, { when: () => true }, h(Provider, { children }))],
      ['a component that also looks at it once', (children) => h(Peeks, { children })],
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
          expect(page.el.textContent!.startsWith('s1')).toBe(true)
          seen.push(page.el.textContent!.slice(2) + target.textContent)
        })
        expect(seen).toEqual(texts)
        await act(() => tree.unmount())
        expect(target.textContent).toBe('')
      })
    })

    // What a component of an app or of ours makes of its children when it reads them once.
    const once = (view: (props: { children?: VNodeChild; open?: boolean }) => VNodeChild): ComponentFn =>
      nativeCompat(view as unknown as ComponentFn)

    it.each<[string, ComponentFn, VNodeChild[], string[]]>([
      ['shows a text in an element', once((p) => h('b', null, p.children)), ['one', 'two', null], ['one', 'two', '']],
      ['asks what they are', once((p) => (typeof p.children === 'string' ? `text ${p.children}` : p.children)),
        ['one', 'two', a('k')], ['text one', 'text two', 'k1']],
      ['decides itself to show nothing', once((p) => (p.open ? p.children : null)), [null, 'one', a('k')], ['', '', '']],
      ['returns them, or another thing', once((p) => p.children ?? 'none'), [a('k'), null, 'one'], ['k1', 'none', 'one']],
      ['wraps them when there are some', once((p) => (p.children ? h('b', null, '<', p.children, '>') : null)),
        [null, 'one', null, a('k')], ['', '<one>', '', '<k1>']],
      ['returns them, and has an effect that reads them', once((p) => {
        effect(() => void p.children)

        return p.children
      }), ['one', 'two', a('k')], ['one', 'two', 'k1']],
      ['returns them out of a computed', once((p) => computed(() => p.children)()), ['one', 'two', null], ['one', 'two', '']],
      ['provides, and returns them or another thing', once((p) => {
        provide(Context, 1)

        return p.children ?? 'none'
      }), ['one', null, 'two'], ['one', 'none', 'two']],
      ['provides, and decides to show nothing', once((p) => {
        const { children } = p
        provide(Context, 1)

        return p.open ? children : null
      }), [null, 'one', a('k')], ['', '', '']],
      ['decides it after a look at them', once((p) => {
        const { children } = p

        return p.open ? children : null
      }), [null, 'one', null], ['', '', '']],
    ])('a component that %s', async (_what, Once, contents, texts) => {
      const seen: (string | null)[] = []
      await show(contents.map((children) => () => div(h(Once, { children }))), () => seen.push(page.el.textContent))
      expect(seen).toEqual(texts)
    })

    it('a callback that reads its children does not start it again', async () => {
      const read: unknown[] = []
      const Reads = once((p) => {
        onMount(() => void read.push(p.children))

        return h('b', null, 'x')
      })
      await show(['one', 'two'].map((children) => () => div(h(Reads, { children }))))
      expect(read).toEqual(['one'])
    })

    it('a provider is set up once, whatever it is given', async () => {
      setups = 0
      const contents = [null, 'one', a('k'), undefined, [a('k', 'k')], 2, false, a('k')]
      const seen: (string | null)[] = []
      await show(contents.map((children) => () => div(h(Provider, { children }))), () => seen.push(page.el.textContent))
      expect(seen).toEqual(['', 'one', 'k1', '', 'k2', '2', '', 'k3'])
      expect(setups).toBe(1)
    })

    it('a provider is the same one with and without the prop children', async () => {
      setups = 0
      const seen: (string | null)[] = []
      await show([{}, { children: a('k') }, {}, { children: () => 'one' }, { children: () => 'two' }, {}]
        .map((props) => () => div(h(Provider, props))), () => seen.push(page.el.textContent))
      expect(seen).toEqual(['', 'k1', '', 'one', 'two', ''])
      expect(setups).toBe(1)
    })

    it('a component that is no provider follows a prop children that goes away', async () => {
      const Plain = once((p) => p.children ?? null)
      const seen: (string | null)[] = []
      await show([{ children: a('k') }, {}, { children: 'one' }].map((props) => () => div(h(Plain, props))), () =>
        seen.push(page.el.textContent))
      expect(seen).toEqual(['k1', '', 'one'])
    })

    it.each<[string, () => VNodeChild, () => VNodeChild, string[]]>([
      ['a text, then another', () => 'one', () => 'two', ['one', 'two']],
      ['nothing, then an element', () => null, () => a('k'), ['', 'k1']],
    ])('a provider on a page of the server goes on: %s', async (_what, before, after, texts) => {
      let set!: Setter<boolean>
      const App = () => {
        const [changed, setChanged] = useState(false)
        set = setChanged

        return div(h(Provider, { children: changed ? after() : before() }), 'z')
      }
      const seen: (string | null)[] = []
      page.el.innerHTML = await renderToString(h(App))
      const node = page.el.querySelector('div')
      setups = 0
      await act(() => void hydrate(page.el, h(App)))
      seen.push(page.el.textContent)
      await act(() => set(true))
      seen.push(page.el.textContent)
      expect(seen).toEqual(texts.map((text) => `${text}z`))
      expect(page.el.querySelector('div')).toBe(node)
      expect(setups).toBe(1)
    })

    it.each<[string, (...children: VNodeChild[]) => VNodeChild]>([
      ['a provider', (...children) => h(Provider, {}, ...children)],
      ['a provider in a provider', (...children) => h(Provider, {}, h(Provider, {}, ...children))],
      ['a provider in a portal', (...children) => createPortal(h(Provider, {}, ...children), target)],
    ])('what stays below %s keeps its state', async (_what, below) => {
      target.textContent = ''
      const text = () => page.el.textContent! + target.textContent
      let seen: string[] = []
      const run = async (views: (() => VNodeChild)[]) => {
        page.log = []
        page.ids = 0
        seen = []
        const tree = await show(views.map((view) => () => div(view())), () => seen.push(text()))
        const log = page.log.join(' ')
        await act(() => tree.unmount())

        return log
      }
      expect(await run([1, 2, 3].map((n) => () => below(a(`n${n}`))))).toBe('+n11 | |')
      expect(seen).toEqual(['n11', 'n21', 'n31'])
      expect(await run([false, true, false].map((open) => () => below(a('c'), open && a('m'))))).toBe('+c1 | +m2 | -m2')
      expect(seen).toEqual(['c1', 'c1m2', 'c1'])
      const list = (keys: string) => () => below([...keys].map((key) => a(key, key)))
      expect(await run([list('xyz'), list('zxy'), list('y')])).toBe('+x1 +y2 +z3 | | -z3 -x1')
      expect(seen).toEqual(['x1y2z3', 'z3x1y2', 'y2'])
    })

    it('stays when it follows its children, also when it looked at them once', async () => {
      const nodes: (Element | null)[] = []
      await show(['one', 'two', null].map((text) => () => div(h(Peeks, { children: text }))), () => {
        nodes.push(page.el.querySelector('b'))
      })
      expect(areSame(nodes as Element[], [nodes[0]!, nodes[0]!, nodes[0]!])).toBe(true)
    })

    describe('a function as its children is the one of the last render', () => {
      let made = 0
      const count = () => ++made
      const live = (read: () => unknown) => read as unknown as VNodeChild
      const set = (view: (props: { children?: VNodeChild }) => VNodeChild): ComponentFn =>
        once((p) => {
          count()

          return view(p)
        })

      it.each<[string, ComponentFn, number]>([
        // Its template follows them.
        ['in an element that the compiler wrote', compiled('(props) => (count(), <div>{props.children}</div>)', { count }), 1],
        ['in an element of h()', set((p) => coreH('div', null, p.children)), 3],
        ['in <Show>', set((p) => coreH(Show, { when: true }, p.children)), 3],
        ['by a component that follows them', set((p) => coreH('div', null, live(() => p.children))), 1],
        ['by one that also looked at them once', set((p) => coreH('div', { title: typeof p.children }, live(() => p.children))), 3],
        ['in <Show>, by a component that follows them', set((p) => coreH(Show, { when: true }, live(() => p.children))), 1],
      ])('shown %s', async (_what, Shows, times) => {
        made = 0
        const seen: (string | null)[] = []
        // Marked, so that it reads them where it is written, whatever its layer does with a component of an app.
        await show([0, 1, 2].map((n) => () => div(h(nativeCompat(Shows), { children: live(() => `now ${n}`) }))), () =>
          seen.push(page.el.textContent))
        expect(seen).toEqual(['now 0', 'now 1', 'now 2'])
        expect(made).toBe(times)
      })
    })

    it('is the same one when a prop that it follows goes and comes back', async () => {
      const Label = nativeCompat(((props: { title?: string; children?: VNodeChild }) =>
        h('b', null, (() => props.title ?? 'none') as unknown as VNodeChild, props.children)) as unknown as ComponentFn)
      const seen: (string | null)[] = []
      await show([{ title: 'x' }, {}, { title: 'y' }].map((props) => () => div(h(Label, { ...props, children: a() }))), () =>
        seen.push(page.el.textContent))
      expect(seen).toEqual(['xa1', 'nonea1', 'ya1'])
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

    it('<Transition> finds its element', async () => {
      const Box = nativeCompat(((props: { children?: VNodeChild }) => coreH('b', null, props.children)) as unknown as ComponentFn)
      const view = (open: boolean) => () => div(h(Transition, { name: 'fade', show: open, children: h(Box, {}, 'x') }))
      await show([view(true), view(false)])
      expect(page.el.querySelector('b')!.className).toMatch(/^fade-leave/)
    })

    it('its element goes to the ref of the last render', async () => {
      const Field = nativeCompat(((props: { ref?: unknown }) => coreH('b', { ref: props.ref as never })) as unknown as ComponentFn)
      const [one, two] = [{ current: null as Element | null }, { current: null as Element | null }]
      const say = (name: string) => (el: Element | null) => page.log.push(`${name} ${el ? 'on' : 'off'}`)
      const view = (ref: unknown) => () => div(h(Field, { ref }))
      const seen: string[] = []
      await show([view(undefined), view(one), view(two), view(say('x')), view(say('y')), () => div('gone')], () => {
        const b = page.el.querySelector('b')
        seen.push([one, two].map((ref) => (ref.current ? ref.current === b : '-')).join(' '))
      })
      expect(seen).toEqual(['- -', 'true -', '- true', '- -', '- -', '- -'])
      expect(page.log.filter((text) => text !== '|')).toEqual(['x on', 'x off', 'y on', 'y off'])
    })

    it('stays when its ref goes and comes back', async () => {
      const Field = nativeCompat(((props: { ref?: unknown; children?: VNodeChild }) =>
        coreH('b', { ref: props.ref as never }, props.children)) as unknown as ComponentFn)
      const ref = { current: null as Element | null }
      const view = (now: unknown) => () => div(h(Field, { ref: now, children: a() }))
      const seen: unknown[] = []
      await show([view(ref), view(undefined), view(ref), () => div('gone')], () => seen.push([page.el.textContent, !!ref.current]))
      expect(seen).toEqual([['a1', true], ['a1', false], ['a1', true], ['gone', false]])
    })

    it('a ref that gives back its cleanup gets that call, not null', async () => {
      const Field = nativeCompat(((props: { ref?: unknown }) => coreH('b', { ref: props.ref as never })) as unknown as ComponentFn)

      const say = (name: string) => (el: Element | null) => {
        page.log.push(`${name} ${el ? 'on' : 'off'}`)

        return () => page.log.push(`${name} cleaned`)
      }
      const view = (name: string) => () => div(h(Field, { ref: say(name) }))
      await show([view('x'), view('y'), () => div('gone')])
      expect(page.log.filter((text) => text !== '|')).toEqual(['x on', 'x cleaned', 'y on', 'y cleaned'])
    })

    describe.each<[string, readonly ['p' | 'ours', 'p' | 'ours']]>([
      ['between two elements', ['p', 'p']],
      ['between two components of ours', ['ours', 'ours']],
      ['between an element and a component after it', ['p', 'ours']],
      ['between a component and an element after it', ['ours', 'p']],
    ])('a ref that goes %s', (_where, kinds) => {
      type Given = { id: string; ref?: unknown; key?: string }
      const Field = nativeCompat(((props: Given) =>
        coreH('b', { id: props.id, ref: props.ref as never })) as unknown as ComponentFn<Given>)
      const at = (i: number, ref: unknown) =>
        kinds[i] === 'p' ? h('p', { key: `k${i}`, id: `e${i}`, ref }) : h(Field, { key: `k${i}`, id: `e${i}`, ref })
      const holds = (ref: { current: Element | null }) => ref.current && ref.current.id
      const turns = [0, 1, 0, 1]

      it('has the element of the last render', async () => {
        const ref = { current: null as Element | null }
        const seen: unknown[] = []
        await show([...turns.map((on) => () => div(at(0, on === 0 ? ref : undefined), at(1, on === 1 ? ref : undefined))), () => div('gone')], () =>
          seen.push(holds(ref)))
        expect(seen).toEqual(['e0', 'e1', 'e0', 'e1', null])
      })

      it('changes places with another ref', async () => {
        const [one, two] = [{ current: null as Element | null }, { current: null as Element | null }]
        const seen: unknown[] = []
        await show(turns.map((on) => () => div(at(0, on ? two : one), at(1, on ? one : two))), () => seen.push([holds(one), holds(two)]))
        expect(seen).toEqual([['e0', 'e1'], ['e1', 'e0'], ['e0', 'e1'], ['e1', 'e0']])
      })

      it('has the element of the place that is there', async () => {
        const ref = { current: null as Element | null }
        const seen: unknown[] = []
        await show(turns.map((on) => () => div(at(on, ref))), () => seen.push(holds(ref)))
        expect(seen).toEqual(['e0', 'e1', 'e0', 'e1'])
      })

      it.each([true, false])('tells a function that one is gone before it gives the other (gives back a cleanup: %s)', async (cleans) => {
        const ref = (el: Element | null) => {
          page.log.push(el ? `on ${el.id}` : 'off')

          return cleans && el ? () => page.log.push('off') : undefined
        }
        await show([...turns.map((on) => () => div(at(0, on === 0 ? ref : undefined), at(1, on === 1 ? ref : undefined))), () => div('gone')])
        expect(page.log.filter((text) => text !== '|')).toEqual(['on e0', 'off', 'on e1', 'off', 'on e0', 'off', 'on e1', 'off'])
      })
    })

    it('can give a handle of its own to a ref object', async () => {
      const Player = nativeCompat(((props: { ref?: { current: unknown }; at: string }) => {
        if (props.ref) props.ref.current = { at: () => props.at }

        return coreH('b', null)
      }) as unknown as ComponentFn)
      const [one, two] = [{ current: null as { at: () => string } | null }, { current: null as { at: () => string } | null }]
      const seen: unknown[] = []
      await show([one, two].map((ref, i) => () => div(h(Player, { ref, at: `at ${i}` }))), () =>
        seen.push([one.current?.at(), two.current?.at()]))
      expect(seen).toEqual([['at 0', undefined], [undefined, 'at 1']])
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

    describe('a prop that has changed', () => {
      type Values = Record<string, unknown>
      type View = (props: Values) => VNodeChild
      const live = (read: () => unknown) => read as unknown as VNodeChild
      /** Shows what `view` gives, and `a1` as long as it is the first setup. */
      const shows = (view: View): ComponentFn =>
        nativeCompat(((props: Values) => h('p', null, view(props), ' ', live(() => props.children))) as unknown as ComponentFn)
      const isOpen = signal(false)

      class Point {
        constructor(readonly x: number) {}
      }
      const One = () => 'one'
      const Two = () => 'two'
      const icon = (name: string) => () => h('b', null, name)
      const marked = (name: string) => Object.assign((v: unknown) => `${name}${String(v)}`, { displayName: name })

      it.each<[string, View, ((n: number) => Values)[], string[]]>([
        ['read in the setup: another one', (p) => String(p.v), [() => ({ v: 'x' }), () => ({ v: 'x' }), () => ({ v: 'y' })],
          ['x a1', 'x a1', 'y a2']],
        ['followed: the same one', (p) => live(() => p.v), [() => ({ v: 'x' }), () => ({ v: 'y' })], ['x a1', 'y a1']],
        ['read in the setup and followed: the same one', (p) => {
          void p.v

          return live(() => p.v)
        }, [() => ({ v: 'x' }), () => ({ v: 'y' })], ['x a1', 'y a1']],
        ['followed by an effect that is over: another one', (p) => {
          const first = p.v
          effect(() => void p.v).dispose()

          return String(first)
        }, [() => ({ v: 'x' }), () => ({ v: 'y' })], ['x a1', 'y a2']],
        ['not read: the same one', () => 'z', [() => ({ v: 'x' }), () => ({ v: 'y' })], ['z a1', 'z a1']],
        ['goes and comes back', (p) => String(p.v), [() => ({ v: 'x' }), () => ({}), () => ({ v: 'x' })],
          ['x a1', 'undefined a2', 'x a3']],
        ['an equal object, at any depth', (p) => JSON.stringify(p.v),
          [0, 0, 1].map((x) => () => ({ v: { a: [{ x }], at: new Date(0) } })),
          [0, 0, 1].map((x, i) => `${JSON.stringify({ a: [{ x }], at: new Date(0) })} a${i === 2 ? 2 : 1}`)],
        ['an object with a class is itself only', (p) => String((p.v as Point).x),
          [() => ({ v: new Point(1) }), () => ({ v: new Point(2) })], ['1 a1', '2 a2']],
        ['a function of each render, called later', (p) => {
          const { format } = p as { format: (v: string) => string }

          return live(() => format('v'))
        }, [0, 1, 2].map((n) => () => ({ format: (v: string) => v + n })), ['v0 a1', 'v1 a1', 'v2 a1']],
        ['a function of each render, called in the setup', (p) => (p.format as (v: string) => string)('v'),
          [0, 1].map((n) => () => ({ format: (v: string) => v + n })), ['v0 a1', 'v1 a2']],
        ['a function of each render in an object', (p) => String((p.actions as { go: () => number }).go()),
          [0, 1].map((n) => () => ({ actions: { go: () => n } })), ['0 a1', '1 a2']],
        ['the same function in an object', (p) => (p.actions as { go: () => string }).go(),
          [0, 1].map(() => () => ({ actions: { go: One } })), ['one a1', 'one a1']],
        ['a component that a factory made', (p) => h(p.icon as ComponentFn),
          ['x', 'y'].map((name) => () => ({ icon: icon(name) })), ['x a1', 'y a1']],
        ['a component that a factory made, in an element of Pyreon', (p) => coreH(p.icon as ComponentFn, null),
          ['x', 'y'].map((name) => () => ({ icon: icon(name) })), ['x a1', 'y a2']],
        ['another function', (p) => (p.format as () => string)(), [() => ({ format: One }), () => ({ format: Two })],
          ['one a1', 'two a2']],
        ['a function with marks of its own is itself only', (p) => (p.format as (v: string) => string)('v'),
          [() => ({ format: marked('m') }), () => ({ format: marked('n') })], ['mv a1', 'nv a2']],
        ['a handler of each render', (p) => {
          const { onClose } = p

          return typeof onClose
        }, [0, 1].map((n) => () => ({ onClose: () => n })), ['function a1', 'function a1']],
        ['an element', (p) => p.icon as VNodeChild, [0, 1].map((n) => () => ({ icon: h('b', null, n) })), ['0 a1', '1 a1']],
        ['an element, then a text', (p) => p.icon as VNodeChild, [() => ({ icon: h('b', null, 0) }), () => ({ icon: 'x' })],
          ['0 a1', 'x a2']],
        ['a signal, then another', (p) => live(p.v as () => unknown), [() => ({ v: signal(1) }), () => ({ v: signal(2) })],
          ['1 a1', '2 a2']],
        ['followed only while it is open', (p) => live(() => (isOpen() ? p.v : 'closed')),
          [() => ({ v: 'x' }), () => ({ v: 'y' })], ['closed a1', 'closed a1']],
      ])('%s', async (_what, view, props, texts) => {
        const Shows = shows(view)
        const seen: (string | null)[] = []
        await show(props.map((of, n) => () => div(h(Shows, { ...of(n), children: a() }))), () => seen.push(page.el.textContent))
        expect(seen).toEqual(texts)
      })

      it('a listener that the setup adds goes with it', async () => {
        const heard = new Set<() => void>()
        const Listens = shows((p) => {
          heard.add(p.heard as () => void)
          onUnmount(() => void heard.delete(p.heard as () => void))

          return 'z'
        })
        const views = ['x', 'y'].map((v) => () => div(h(Listens, { heard: () => page.log.push(v) })))
        await show([...views, () => div('gone')], () => heard.forEach((call) => call()))
        expect(page.log).toEqual(['x', '|', 'y', '|'])
      })

      it('read by a handler only: the same one, and the handler gets the value of now', async () => {
        const Asks = shows((p) => h('button', { onClick: () => page.log.push(String(p.v)) }, 'z'))
        await show(['x', 'y'].map((v) => () => div(h(Asks, { v, children: a() }))), () => page.el.querySelector('button')!.click())
        expect(page.log).toEqual(['+a1', 'x', '|', 'y'])
      })

      it('an unmarked component of ours that sets something up is a new one as well', async () => {
        const Inner = (p: Values) => {
          onMount(() => undefined)

          return coreH('p', null, String(p.v), ' ', live(() => p.children))
        }
        const Outer = nativeCompat(((p: Values) =>
          live(() => coreH(Inner as ComponentFn, { v: p.v, children: p.children }))) as unknown as ComponentFn)
        const seen: (string | null)[] = []
        await show(['x', 'y'].map((v) => () => div(h(Outer, { v, children: a() }))), () => seen.push(page.el.textContent))
        expect(seen.map((text) => text!.split(' ')[0])).toEqual(['x', 'y'])
      })
    })

    describe('a component that takes its children apart', () => {
      const row = (child: VNodeChild) => h('li', null, child)
      /** One of ours, as `List` with a wrapper is: it looks at them once, in its setup. */
      const Rows = once((p) => {
        const { children } = p
        const list = (children as VNode).children ?? [children]

        return h('ul', null, ...(Array.isArray(children) ? children : list).filter(Boolean).map(row))
      })
      it.each<[string, (() => VNodeChild)[], string[]]>([
        ['two', [() => ['x', 'y'].map((k) => h('b', { key: k }, k)), () => ['y', 'z'].map((k) => h('b', { key: k }, k))],
          ['x|y', 'y|z']],
        ['one', [() => h('b', null, 'x'), () => h('b', null, 'y')], ['x', 'y']],
        ['one that comes and goes', [false, true, false].map((on) => () => [h('b', { key: 1 }, 'x'), on && h('b', { key: 2 }, 'y')]),
          ['x', 'x|y', 'x']],
        ['a component of the app', [0, 1].map((n) => () => [a(`n${n}`, 'k'), h('b', { key: 'b' }, n)]), ['n01|0', 'n12|1']],
      ])('%s', async (_what, contents, texts) => {
        const seen: string[] = []
        await show(contents.map((children) => () => div(h(Rows, { children: children() }))), () =>
          seen.push([...page.el.querySelectorAll('li')].map((li) => li.textContent).join('|')))
        expect(seen).toEqual(texts)
      })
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

    it('below <UserScope> it is new after a sign-out, with all it held', async () => {
      const user = signal('anna')
      let setTyped!: Setter<string>
      const Name = () => {
        const [name] = useState(() => user.peek())
        const first = useRef(name)
        const [typed, set] = useState('')
        setTyped = set

        return h('p', null, `${name} ${first.current} ${typed}`, h('input', { defaultValue: name }))
      }
      const shown = () => `${page.el.textContent} ${page.el.querySelector('input')!.value}`
      const tree = root(page.el)
      await act(() => tree.render(div(h(UserScope, null, h(Tab, { open: () => true }, h(Name))))))
      await act(() => setTyped('secret'))
      expect(shown()).toBe('anna anna secret anna')
      const late = setTyped
      const signedOut = resetScope('user')
      expect(page.el.textContent).toBe('')
      user.set('bert')
      await signedOut
      await act(() => late('secret'))
      expect(shown()).toBe('bert bert  bert')
      await act(() => tree.unmount())
    })

    it.each<[string, (child: VNodeChild) => VNodeChild, string[]]>([
      ['an only child', (child) => h(UserScope, null, child), ['', 'k1', '', 'k2', '']],
      ['one beside another', (child) => h(UserScope, null, a('s'), child), ['s1', 's1k2', 's1', 's3k4', 's3']],
    ])('%s of <UserScope> comes and goes, also after a sign-out', async (_what, scope, texts) => {
      const seen: string[] = []
      const tree = root(page.el)
      const render = async (child: VNodeChild) => {
        await act(() => tree.render(div(scope(child))))
        seen.push(page.el.textContent!)
      }
      await render(null)
      await render(a('k'))
      await render(false)
      // Outside `act()`: the one of the original waits for a promise, the one of the cases does not.
      await resetScope('user')
      await render(a('k'))
      await render(null)
      expect(seen).toEqual(texts)
      await act(() => tree.unmount())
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
