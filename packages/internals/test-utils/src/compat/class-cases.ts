/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/**
 * Class components. The expected texts are what React 19.3.1 and Preact 11.3 do
 * with the same code: the cases ran against both.
 */
import { type ComponentFn, h as pyreonH, nativeCompat, provide, registerErrorHandler, type VNodeChild } from '@pyreon/core'
import { ErrorBoundaryContext } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { _b, _markFlowControl } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spyOnErrors } from '../reported-errors'
import type { CompatLayer } from './layer'
import { broken, stage } from './stage'

interface Shown {
  name: string
  n?: number
  children?: VNodeChild
}

interface Count {
  count: number
}

export function classCases(layer: CompatLayer): void {
  const { act, Component, createContext, forwardRef, h, hydrate, memo, PureComponent, useEffect, useState } = layer
  const { page, a, div, html, show } = stage(layer)
  const log = (what: string): void => void page.log.push(what)

  /** Logs its whole life. Shows its number and its children. */
  class Life extends Component<Shown, Count> {
    static getDerivedStateFromProps(props: Shown, state: Count) {
      log(`${props.name} derive ${state.count}`)

      return null
    }

    constructor(props: Shown) {
      super(props)
      this.state = { count: 0 }
      log(`${props.name} new`)
    }

    override shouldComponentUpdate(next: Shown, state: Count) {
      log(`${next.name} should ${this.props.n}>${next.n} ${this.state.count}>${state.count}`)

      return next.n !== 99
    }

    override getSnapshotBeforeUpdate(before: Shown) {
      log(`${before.name} snapshot ${page.el.querySelector(`#${before.name}`)?.getAttribute('title')}`)

      return 'snap'
    }

    override componentDidMount() {
      log(`${this.props.name} mounted`)
    }

    override componentDidUpdate(before: Shown, state: Count, snapshot: unknown) {
      log(`${before.name} updated ${before.n}>${this.props.n} ${state.count}>${this.state.count} ${snapshot}`)
    }

    override componentWillUnmount() {
      log(`${this.props.name} ends`)
    }

    override render() {
      log(`${this.props.name} render`)

      return h('p', { id: this.props.name, title: `${this.props.n} ${this.state.count}` }, this.props.children)
    }
  }

  describe('the life of a class component', () => {
    it('calls the methods in order: mounted, updated, ended', async () => {
      const view = (n: number) => () => h(Life, { name: 'out', n, children: h(Life, { name: 'in', n }) })
      await show([view(1), view(2), () => null])
      expect(page.log).toEqual([
        'out new', 'out derive 0', 'out render',
        'in new', 'in derive 0', 'in render',
        'in mounted', 'out mounted',
        '|',
        // As in Preact: a snapshot comes right after the render of its component.
        // React takes them all when everything has rendered, a child's first.
        'out derive 0', 'out should 1>2 0>0', 'out render', 'out snapshot 1 0',
        'in derive 0', 'in should 1>2 0>0', 'in render', 'in snapshot 1 0',
        'in updated 1>2 0>0 snap', 'out updated 1>2 0>0 snap',
        '|',
        'out ends', 'in ends',
      ])
    })

    it('a render that shouldComponentUpdate refuses still takes the new props', async () => {
      let life!: Life
      const view = (n: number) => () => h(Life, { name: 'x', n, ref: (c: Life | null) => c && (life = c) })
      await show([view(1), view(99)])
      expect(page.el.querySelector('p')!.title).toBe('1 0')
      expect(life.props).toMatchObject({ n: 99 })
      page.log = []

      // Preact calls the callback before componentDidUpdate, React after it.
      await act(() => life.forceUpdate(() => log('called')))
      expect(page.el.querySelector('p')!.title).toBe('99 0')
      expect(page.log).toEqual(['x derive 0', 'x render', 'x snapshot 1 0', 'x updated 99>99 0>0 snap', 'called'])
    })

    it('calls the old methods too', async () => {
      const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      class Old extends Component<Shown, Count> {
        override state = { count: 0 }

        UNSAFE_componentWillMount() {
          log('will mount')
          this.setState({ count: 5 })
        }

        UNSAFE_componentWillReceiveProps(next: Shown) {
          log(`will receive ${this.props.n}>${next.n}`)
          this.setState({ count: next.n! * 10 })
        }

        UNSAFE_componentWillUpdate(next: Shown, state: Count) {
          log(`will update ${this.props.n}>${next.n} ${this.state.count}>${state.count}`)
        }

        override render() {
          return h('p', null, `${this.props.n} ${this.state.count}`)
        }
      }
      let old!: Old
      const view = (n: number) => () => h(Old, { name: 'x', n, ref: (c: Old | null) => c && (old = c) })
      await show([view(1), view(2)], (i) => expect(html()).toBe(['<p>1 5</p>', '<p>2 20</p>'][i]))
      await act(() => old.setState({ count: 7 }))
      expect(html()).toBe('<p>2 7</p>')
      expect(page.log).toEqual([
        'will mount', '|', 'will receive 1>2', 'will update 1>2 5>20', 'will update 2>2 20>7',
      ])
      spy.mockRestore()
    })

    it('calls no old method in a class that has a new one', async () => {
      const error = spyOnErrors()
      class Mixed extends Life {
        componentWillMount() {
          log('will mount')
        }

        componentWillReceiveProps() {
          log('will receive')
        }
      }
      await show([() => h(Mixed, { name: 'x', n: 1 }), () => h(Mixed, { name: 'x', n: 2 })])
      expect(page.log.filter((entry) => entry.startsWith('will'))).toEqual([])
      error.mockRestore()
    })

    it('stays when its parent renders, and another class at its place is new', async () => {
      class Other extends Life {}
      await show([
        () => div(h(Life, { name: 'x', n: 1 })),
        () => div(h(Life, { name: 'x', n: 2 })),
        () => div(h(Other, { name: 'y', n: 3 })),
      ])
      expect(page.log.filter((entry) => / (new|ends|mounted)$/.test(entry))).toEqual([
        'x new', 'x mounted', 'x ends', 'y new', 'y mounted',
      ].sort((one, two) => page.log.indexOf(one) - page.log.indexOf(two)))
      expect(html()).toBe('<div><p id="y" title="3 0"></p></div>')
    })
  })

  describe('the state of a class component', () => {
    class Counter extends Component<{ step: number }, Count> {
      override state = { count: 0 }
      renders = 0

      override render() {
        this.renders++

        return h('b', null, this.state.count)
      }
    }
    let counter!: Counter
    const counterRef = (c: Counter | null) => c && (counter = c)

    it('merges, takes functions, and renders once for all changes of one event', async () => {
      await show([() => h(Counter, { step: 10, ref: counterRef })])
      await act(() => {
        counter.setState({ count: 1 })
        counter.setState((state, props) => ({ count: state.count + props.step }))
        // The state of the page, until the next render.
        log(`now ${counter.state.count}`)
        counter.setState(null)
        counter.setState((state) => ({ count: state.count * 2 }), function (this: unknown) {
          log(`called ${counter.state.count} ${html()} ${this === counter}`)
        })
      })
      expect(page.log).toEqual(['now 0', 'called 22 <b>22</b> true'])
      expect(counter.renders).toBe(2)
      await act(() => counter.setState(null))
      expect(counter.renders).toBe(2)
    })

    it('a callback runs also when shouldComponentUpdate refuses the change', async () => {
      class Refuses extends Counter {
        override shouldComponentUpdate() {
          return false
        }
      }
      await show([() => h(Refuses, { step: 1, ref: counterRef })])
      await act(() => counter.setState({ count: 1 }, () => log(`called ${counter.state.count} ${html()}`)))
      expect(page.log).toEqual(['called 1 <b>0</b>'])
    })

    it('a change in componentDidMount is shown before anything is painted', async () => {
      class Early extends Component<object, Count> {
        override state = { count: 0 }

        override componentDidMount() {
          this.setState({ count: 1 })
        }

        override componentDidUpdate(_props: object, state: Count) {
          log(`from ${state.count} to ${this.state.count}`)
        }

        override render() {
          return h('b', null, this.state.count)
        }
      }
      await show([() => h(Early, {})])
      expect(html()).toBe('<b>1</b>')
      expect(page.log).toEqual(['from 0 to 1'])
    })

    it('getDerivedStateFromProps changes it before every render', async () => {
      class Derived extends Component<{ n: number }, { twice: number; own: string }> {
        static getDerivedStateFromProps = (props: { n: number }) => ({ twice: props.n * 2 })
        override state = { twice: 0, own: 'mine' }

        override render() {
          return h('b', null, `${this.state.twice} ${this.state.own}`)
        }
      }
      const seen: string[] = []
      await show([() => h(Derived, { n: 1 }), () => h(Derived, { n: 4 })], () => seen.push(html()))
      expect(seen).toEqual(['<b>2 mine</b>', '<b>8 mine</b>'])
    })

    it('a set after the end does nothing', async () => {
      const error = spyOnErrors()
      const tree = await show([() => h(Counter, { step: 1, ref: counterRef })])
      tree.unmount()
      await act(() => counter.setState({ count: 3 }))
      expect(page.el.childNodes.length).toBe(0)
      expect(error).not.toHaveBeenCalled()
      error.mockRestore()
    })
  })

  describe('what a class component gets', () => {
    it('a PureComponent renders again only for other props or another state', async () => {
      let bodies = 0
      let pure!: Pure
      class Pure extends PureComponent<Shown, Count> {
        override state = { count: 0 }

        override render() {
          bodies++

          return h('i', null, `${this.props.name}${this.state.count}`)
        }
      }
      // One ref function: a new one would be a new prop where the ref is one.
      const ref = (c: Pure | null) => c && (pure = c)
      const view = (name: string) => () => h(Pure, { name, ref })
      await show([view('a'), view('a'), view('b')], (i) => expect(bodies).toBe([1, 1, 2][i]))
      await act(() => pure.setState({ count: 0 }))
      expect(bodies).toBe(2)
      await act(() => pure.setState({ count: 1 }))
      expect(bodies).toBe(3)
      expect(html()).toBe('<i>b1</i>')
    })

    it('defaultProps, for what is missing or undefined', async () => {
      class Greets extends Component<{ hello?: string | undefined; name?: string | null }> {
        static defaultProps = { hello: 'Hello', name: 'you' }

        override render() {
          return `${this.props.hello} ${this.props.name}`
        }
      }
      const seen: string[] = []
      await show([
        () => h(Greets, {}),
        () => h(Greets, { hello: undefined, name: 'Ann' }),
        () => h(Greets, { hello: 'Bye', name: null }),
      ], () => seen.push(html()))
      expect(seen).toEqual(['Hello you', 'Hello Ann', 'Bye null'])
    })

    it('contextType, also after a change that a component between does not see', async () => {
      const Theme = createContext('none')
      class Reads extends Component {
        static contextType = Theme

        override render() {
          return h('i', null, this.context as string)
        }
      }
      class Between extends PureComponent {
        override render() {
          log('between')

          return h(Reads, {})
        }
      }
      const view = (value: string) => () => h(Theme.Provider, { value }, h(Between, {}))
      const seen: string[] = []
      await show([() => h(Reads, {}), view('light'), view('dark')], () => seen.push(html()))
      expect(seen).toEqual(['<i>none</i>', '<i>light</i>', '<i>dark</i>'])
      expect(page.log).toEqual(['|', 'between', '|'])
    })

    it('a ref that gets the instance, and null at the end', async () => {
      class Field extends Component<Shown> {
        focus = () => `focus ${this.props.name}`

        override render() {
          return h('input', null)
        }
      }
      const ref = { current: null as Field | null }
      const Forwards = forwardRef((props: { name: string }, given) => h(Field, { ...props, ref: given }))
      const seen: unknown[] = []
      await show([
        () => h(Field, { name: 'x', ref }),
        () => h(Field, { name: 'y', ref }),
        () => null,
        () => h(Forwards, { name: 'z', ref }),
      ], () => seen.push(ref.current && ref.current.focus()))
      expect(seen).toEqual(['focus x', 'focus y', null, 'focus z'])
    })

    it('memo around it skips a render from above, not one of its own', async () => {
      let life!: Inner
      class Inner extends Life {
        override componentDidMount() {
          life = this
        }
      }
      const Memo = memo(Inner as unknown as (props: Record<string, unknown>) => VNodeChild)
      const view = (name: string) => () => h(Memo as unknown as ComponentFn<Shown>, { name, n: 1 })
      await show([view('a'), view('a'), view('b')])
      await act(() => life.setState({ count: 4 }))
      expect(page.log.filter((entry) => entry.endsWith('render') || entry === '|')).toEqual([
        'a render', '|', '|', 'b render', 'b render',
      ])
      expect(html()).toBe('<p id="b" title="1 4"></p>')
    })
  })

  describe('a class component that takes errors', () => {
    let fail: (() => void) | undefined
    const Fails: ComponentFn<{ now?: boolean }> = ({ now }) => {
      const [bad, setBad] = useState(now ?? false)
      fail = () => setBad(true)
      if (bad) broken('no')

      return h('i', null, 'fine')
    }

    class Takes extends Component<{ name: string; children?: VNodeChild }, { error: Error | null }> {
      static getDerivedStateFromError = (error: Error) => ({ error })
      override state: { error: Error | null } = { error: null }

      override componentDidCatch(error: unknown) {
        log(`${this.props.name} caught ${(error as Error).message}`)
      }

      override render() {
        const { error } = this.state

        return error ? h('b', null, `${this.props.name}: ${error.message}`) : this.props.children
      }
    }
    let quiet: { mockRestore: () => void }
    beforeEach(() => {
      quiet = spyOnErrors()
    })
    afterEach(() => quiet.mockRestore())

    it('of a first render', async () => {
      await show([() => div(a(), h(Takes, { name: 'near', children: h(Fails, { now: true }) }))])
      expect(html()).toBe('<div><i>a1</i><b>near: no</b></div>')
      expect(page.log).toEqual(['near caught no', '+a1'])
    })

    it('of a later render, the nearest one, and it can try again', async () => {
      let near!: Takes
      const view = () =>
        h(Takes, {
          name: 'far',
          children: [
            h('u', null, 'stays'),
            h(Takes, { name: 'near', ref: (c: Takes | null) => c && (near = c), children: h(Fails) }),
          ],
        })
      await show([view])
      expect(html()).toBe('<u>stays</u><i>fine</i>')
      await act(() => fail!())
      expect(html()).toBe('<u>stays</u><b>near: no</b>')
      expect(page.log).toEqual(['near caught no'])

      await act(() => near.setState({ error: null }))
      expect(html()).toBe('<u>stays</u><i>fine</i>')
    })

    it('of an update in a component of Pyreon, on a page without an <ErrorBoundary>', async () => {
      // As on a page just loaded: no boundary of an earlier case has asked for it.
      _b.x = null
      const bad = signal(false)
      const text = () => (bad() ? broken('no') : 'fine')
      const Native = nativeCompat(() => pyreonH('i', null, text))
      await show([() => h(Takes, { name: 'near', children: h(Native) })])
      expect(html()).toBe('<i>fine</i>')
      await act(() => bad.set(true))
      expect(html()).toBe('<b>near: no</b>')
      expect(page.log).toEqual(['near caught no'])
    })

    it('of the cleanup of a component that goes', async () => {
      let close!: () => void
      const Ends: ComponentFn = () => {
        useEffect(() => () => broken('end'), [])

        return 'here'
      }
      const Shows: ComponentFn = () => {
        const [on, setOn] = useState(true)
        close = () => setOn(false)

        return on ? h(Ends) : 'gone'
      }
      await show([() => h(Takes, { name: 'near', children: h(Shows) })])
      expect(html()).toBe('here')
      await act(() => close())
      expect(html()).toBe('<b>near: end</b>')
    })

    it('of the ref of an element, also of one it makes itself', async () => {
      const ref = (el: Element | null) => void (el && broken('ref'))
      class Own extends Takes {
        override render(): VNodeChild {
          return this.state.error ? super.render() : h('u', { ref }, 'own')
        }
      }
      await show([() => div(h(Takes, { name: 'near', children: h('i', { ref }, 'x') }), h(Own, { name: 'own' }))])
      expect(html()).toBe('<div><b>near: ref</b><b>own: ref</b></div>')
      expect(page.log).toEqual(['near caught ref', 'own caught ref'])
    })

    it('with componentDidCatch alone', async () => {
      class Catches extends Component<{ children?: VNodeChild }, { failed: boolean }> {
        override state = { failed: false }

        override componentDidCatch() {
          this.setState({ failed: true })
        }

        override render() {
          return this.state.failed ? 'failed' : this.props.children
        }
      }
      await show([() => h(Catches, { children: h(Fails) })])
      await act(() => fail!())
      expect(html()).toBe('failed')
    })

    describe('and the error handler of the app hears of it once', () => {
      let heard: string[]
      let stop: () => void

      class ThrowsOn extends Takes {
        override render(): VNodeChild {
          if (this.state.error) throw this.state.error

          return this.props.children
        }
      }

      beforeEach(() => {
        heard = []
        stop = registerErrorHandler(({ error }) => void heard.push((error as Error).message))
      })

      afterEach(() => stop())

      it('in a later render', async () => {
        await show([() => h(Takes, { name: 'near', children: h(Fails) })])
        await act(() => fail!())
        expect(page.log).toEqual(['near caught no'])
        expect(heard).toEqual(['no'])
      })

      it('in the first render', async () => {
        await show([() => h(Takes, { name: 'near', children: h(Fails, { now: true }) })])
        expect(html()).toBe('<b>near: no</b>')
        expect(heard).toEqual(['no'])
      })

      it('while it takes over the page of the server', async () => {
        page.el.innerHTML = '<p><i>fine</i><u>end</u></p>'
        const near = h(Takes, { name: 'near', children: h(Fails, { now: true }) })
        await act(() => void hydrate(page.el, h('p', null, near, h('u', null, 'end'))))
        expect(html()).toBe('<p><b>near: no</b><u>end</u></p>')
        expect(heard).toEqual(['no'])
      })

      it('when a boundary throws it on', async () => {
        await show([() => h(Takes, { name: 'far', children: h(ThrowsOn, { name: 'near', children: h(Fails) }) })])
        await act(() => fail!())
        expect(html()).toBe('<b>far: no</b>')
        expect(heard).toEqual(['no'])
      })

      it('each time it comes: a boundary that tried again reports the next one', async () => {
        let near!: Takes
        const ref = (c: Takes | null) => c && (near = c)
        await show([() => h(Takes, { name: 'near', ref, children: h(Fails) })])
        await act(() => fail!())
        await act(() => near.setState({ error: null }))
        await act(() => fail!())
        expect(heard).toEqual(['no', 'no'])
      })
    })

    it('but not redirect() and notFound(), also when one comes right after an error', async () => {
      // The mark that `notFound()` of `@pyreon/router` puts on what it throws.
      const missing = new Error('missing')
      _markFlowControl(missing)
      const Missing: ComponentFn = () => {
        throw missing
      }
      const seen: unknown[] = []
      const Router = nativeCompat((props: { children?: VNodeChild }): VNodeChild => {
        provide(ErrorBoundaryContext, (error) => seen.push(error) > 0)

        return props.children
      })
      await show([() => h(Router, null, h(Takes, { name: 'near', children: [h(Fails, { now: true }), h(Missing)] }))])
      expect(seen).toEqual([missing])
      expect(page.log).toEqual(['near caught no'])
    })

    it('not its own: they go to the one above', async () => {
      class Broken extends Takes {
        override render(): VNodeChild {
          broken('own')
        }
      }
      await show([() => h(Takes, { name: 'above', children: h(Broken, { name: 'broken' }) })])
      expect(html()).toBe('<b>above: own</b>')
      expect(page.log).toEqual(['above caught own'])
    })

    it('not those of what it shows instead', async () => {
      class Again extends Takes {
        override render(): VNodeChild {
          return h(Fails, { now: true })
        }
      }
      await show([() => h(Takes, { name: 'above', children: h(Again, { name: 'again' }) })])
      expect(html()).toBe('<b>above: no</b>')
    })
  })
}
