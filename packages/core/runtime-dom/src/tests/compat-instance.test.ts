/**
 * The patch core of the compat layers whose components run again on every
 * render (#5249), without a layer: a position keeps its component, its state
 * and its nodes from one render to the next.
 *
 * `component()` below is the smallest layer there can be. What React does with
 * the same trees is checked by the cases in `@pyreon/test-utils/compat`.
 */
import {
  _rp,
  type ComponentFn,
  ErrorBoundary,
  For,
  Fragment,
  h as coreH,
  Match,
  nativeCompat,
  onMount,
  Portal,
  type Props,
  Show,
  Switch,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { _createVNode } from '@pyreon/core/internal'
import { effect as follow, signal } from '@pyreon/reactivity'
import { _tellAskers } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, KeepAlive, mount, Transition } from '../index'
import {
  compatComponent,
  type CompatEffect,
  type CompatInstance,
  type CompatState,
  endEffect,
  flushCompat,
  INSERTION,
  LAYOUT,
  PASSIVE,
  queueEffect,
  rootKids,
  setUp,
  takeTurn,
  type Turn,
} from '../compat'

let el: HTMLElement
let log: string[]
let ids: number
let error: { mock: { calls: unknown[][] }; mockRestore: () => void }

beforeEach(() => {
  el = document.body.appendChild(document.createElement('div'))
  log = []
  ids = 0
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  const left = said()
  error.mockRestore()
  el.remove()
  if (left) throw new Error(`Nobody expected this on the console: ${left}`)
})

/** What was said on the console; the test that expects something takes it. */
const said = (): string => error.mock.calls.splice(0).map((call) => call.join(' ')).join('\n')
const html = (): string => el.innerHTML.replace(/<!--.*?-->/gs, '')
const settled = () => new Promise<void>((r) => setTimeout(r))

// ─── The smallest layer ──────────────────────────────────────────────────────

type Body = (x: CompatInstance, props: Props) => VNodeChild

/** Elements as a layer makes them: a component's children are a prop, a list stays a list. */
function h(type: string | symbol | ComponentFn<never>, props: object | null, ...children: VNodeChild[]): VNode {
  const { key = null, ...rest } = { ...props } as Props & { key?: string }
  const own = typeof type === 'function'
  if (own && children.length) rest.children = children.length === 1 ? children[0] : children

  return _createVNode(type as VNode['type'], rest, own ? [] : children, key)
}

const component = (body: Body): ComponentFn => compatComponent(body)

function state<T>(x: CompatInstance, first: T): [T, (value: T) => void] {
  const s = (x.hooks[0] ??= { value: first }) as CompatState
  s.shown = s.value

  return [
    s.value as T,
    (value) => {
      s.value = value
      x.scheduleRerender(s)
    },
  ]
}

function effect(x: CompatInstance, when: CompatEffect['when'], fn: () => unknown): void {
  const e: CompatEffect = { when, fn, owner: x }
  x.effects.push(e)
  x.ends.push(() => endEffect(e))
}

/** `<i>` with its name and a number that stays as long as the instance does. */
const Named = component((x, props) => {
  const { name } = props as { name: string }
  if (!x.hooks.length) {
    x.hooks.push(++ids)
    log.push(`+${name}${ids}`)
    x.ends.push(() => log.push(`-${name}${x.hooks[0] as number}`))
  }

  return h('i', null, name, String(x.hooks[0]))
})

const a = (name: string, key?: string): VNode => h(Named, key ? { name, key } : { name })

/** Shows one view after the other in one component; `after` looks at each. */
async function show(views: (() => VNodeChild)[], after?: (i: number) => void): Promise<() => void> {
  let set!: (i: number) => void
  const Root = component((x) => {
    const [i, setI] = state(x, 0)
    set = setI

    return views[i]!()
  })
  const stop = mount(h(Root, null), el)
  await settled()
  after?.(0)
  for (let i = 1; i < views.length; i++) {
    set(i)
    await settled()
    after?.(i)
  }

  return stop
}

const views = (n: number, view: (i: number) => VNodeChild) =>
  Array.from({ length: n }, (_, i) => () => view(i))

describe('positions', () => {
  it.each<[string, VNodeChild[], string[]]>([
    ['a key finds its component', [
      h('p', null, a('x', 'x'), a('y', 'y'), a('z', 'z')),
      h('p', null, a('z', 'z'), a('n', 'n'), a('x', 'x')),
    ], ['x1y2z3', 'z3n4x1']],
    ['without keys the place counts, and null holds one', [
      h('p', null, null, a('x')),
      h('p', null, a('n'), a('x')),
      h('p', null, false, a('x')),
    ], ['x1', 'n2x1', 'x1']],
    ['an only child is found by its key alone', [
      h('p', null, a('x'), a('y', 'y')),
      h('p', null, a('y', 'y')),
    ], ['x1y2', 'y2']],
    ['an array and a fragment are positions of their own', [
      h('p', null, 's', [a('x', 'x')], h(Fragment, null, a('f'), 'g')),
      h('p', null, 's', [a('n', 'n'), a('x', 'x')], h(Fragment, null, a('f'), 'h')),
    ], ['sx1f2g', 'sn3x1f2h']],
    ['a fragment with a key ends with its key', [
      h('p', null, h(Fragment, { key: '1' }, a('x')), 'e'),
      h('p', null, h(Fragment, { key: '2' }, a('x')), 'e'),
    ], ['x1e', 'x2e']],
    ['a list that moves takes all its nodes', [
      h('p', null, h(Fragment, { key: '1' }, a('x'), 't'), h('b', { key: '2' }, 'b')),
      h('p', null, h('b', { key: '2' }, 'b'), h(Fragment, { key: '1' }, a('x'), 't')),
    ], ['x1tb', 'bx1t']],
    ['a list that was empty fills in its place', [
      h('p', null, h(Fragment, null, null, []), 'e'),
      h('p', null, h(Fragment, null, 'n', [a('x')]), 'e'),
    ], ['e', 'nx1e']],
    ['numbers and texts change', [h('p', null, 1, 'a'), h('p', null, 2, 'b'), h('p', null, 2, 'b')], ['1a', '2b', '2b']],
    ['nothing, then something, then nothing', [null, a('x'), true], ['', 'x1', '']],
  ])('%s', async (_what, trees, texts) => {
    const seen: string[] = []
    await show(trees.map((tree) => () => tree), () => seen.push(el.textContent!))
    expect(seen).toEqual(texts)
  })

  it('a component that shows nothing is put in its place later', async () => {
    const sets: Record<string, (on: boolean) => void> = {}
    const Later = component((x, props) => {
      const { name } = props as { name: string }
      const [on, set] = state(x, false)
      sets[name] = set

      return on ? h('i', null, name) : null
    })
    const later = (name: string) => h(Later, { name })
    const App = component(() => h(Fragment, null, later('5'), h('b', null, later('6'), 'y', [later('7')]), later('8')))
    // 1 to 4 have no position above them, 5 to 8 do.
    mount(h(Fragment, null, later('1'), h('p', null, later('2'), 'x', later('3')), later('4'), h(App, null)), el)
    for (const name of ['4', '3', '2', '1', '8', '7', '6', '5']) {
      sets[name]!(true)
      flushCompat()
    }
    expect(html()).toBe(
      '<i>1</i><p><i>2</i>x<i>3</i></p><i>4</i><i>5</i><b><i>6</i>y<i>7</i></b><i>8</i>',
    )
  })

  it('rootKids: a fragment without a key is only its children', () => {
    const kids = ['x', 'y']
    expect(rootKids(h(Fragment, null, ...kids))).toEqual(kids)
    expect(rootKids(kids)).toBe(kids)
    const keyed = h(Fragment, { key: 1 }, ...kids)
    expect(rootKids(keyed)).toEqual([keyed])
  })
})

describe('elements', () => {
  it('changes props in place, and a handler is always the last one', async () => {
    const trees: Props[] = [
      { class: 'a', title: 't', style: { color: 'red' }, onClick: () => log.push('one') },
      { class: 'b', id: 'i', style: { color: 'red' }, onClick: () => log.push('two') },
      { class: 'b', id: 'i', style: { color: 'blue' } },
    ]
    let p!: HTMLElement
    await show(views(3, (i) => h('p', trees[i]!)), (i) => {
      p ??= el.querySelector('p')!
      p.click()
      expect(el.querySelector('p')).toBe(p)
      if (i === 1) expect([p.className, p.id, p.title, p.style.color]).toEqual(['b', 'i', '', 'red'])
    })
    expect(p.style.color).toBe('blue')
    expect(log).toEqual(['one', 'two'])
  })

  it('a handler that comes with a later render is removed with the element', async () => {
    let p!: HTMLElement
    const stop = await show([
      () => h('p', null),
      () => h('p', { onScroll: () => log.push('scroll') }),
    ])
    p = el.querySelector('p')!
    p.dispatchEvent(new Event('scroll'))
    stop()
    p.dispatchEvent(new Event('scroll'))
    expect(log).toEqual(['scroll'])
  })

  it('a function as a prop is read again when it or its signal changes', async () => {
    const n = signal(1)
    await show([
      () => h('p', { class: () => `a${n()}` }),
      () => h('p', { class: () => `b${n()}` }),
      () => h('p', { class: 'plain' }),
    ], (i) => {
      const p = el.querySelector('p')!
      expect(p.className).toBe(['a1', 'b2', 'plain'][i])
      n.set(2)
      expect(p.className).toBe(['a2', 'b2', 'plain'][i])
    })
  })

  it('writes the value of a field also when the render did not change it', async () => {
    let render!: () => void
    const App = component((x) => {
      render = () => x.scheduleRerender()

      return h('input', { value: 'kept' })
    })
    mount(h(App, null), el)
    const input = el.querySelector('input')!
    input.value = 'typed'
    render()
    await settled()
    expect(input.value).toBe('kept')
  })

  it('refs: an object, a function, a function with a cleanup', async () => {
    const box: { current: unknown } = { current: 'empty' }
    const fn = (x: Element | null) => log.push(`fn ${x?.tagName ?? 'null'}`)
    const own = () => {
      log.push('own')

      return () => log.push('own ends')
    }
    const refs = [box, box, fn, own, undefined]
    await show(views(5, (i) => h('p', { ref: refs[i] })), (i) => {
      expect(box.current).toBe(i < 2 ? el.querySelector('p') : null)
    })
    expect(log).toEqual(['fn P', 'fn null', 'own', 'own ends'])
  })
})

describe('effects', () => {
  const Effects = component((x, props) => {
    const { name, children } = props as { name: string; children?: VNodeChild }
    for (const [kind, when] of [['passive', PASSIVE], ['layout', LAYOUT], ['insertion', INSERTION]] as const) {
      effect(x, when, () => {
        log.push(`${name} ${kind}`)

        return () => log.push(`${name} ${kind} ends`)
      })
    }

    return children ?? null
  })

  it('insertion, layout, passive; a child before its parent; the parent ends first', async () => {
    const stop = mount(h(Effects, { name: 'parent' }, h(Effects, { name: 'child' })), el)
    expect(log).toEqual(['child insertion', 'parent insertion', 'child layout', 'parent layout'])
    log = []
    await settled()
    expect(log).toEqual(['child passive', 'parent passive'])
    log = []
    stop()
    expect(log.map((line) => line.split(' ')[0])).toEqual([
      'parent', 'parent', 'parent', 'child', 'child', 'child',
    ])
  })

  it('an effect of a component that is gone does not run', async () => {
    mount(h(Effects, { name: 'x' }), el)()
    log = []
    await settled()
    expect(log).toEqual([])
  })

  it('an error goes to the error boundary, or to the console', async () => {
    const Bad = component((x) => {
      effect(x, PASSIVE, () => {
        throw new Error('late')
      })

      return 'fine'
    })
    mount(h(ErrorBoundary, { fallback: (e: unknown) => `caught ${(e as Error).message}`, children: h(Bad, null) }), el)
    expect(el.textContent).toBe('fine')
    await settled()
    expect(el.textContent).toBe('caught late')
    said()

    const Leaves = component((x) => {
      effect(x, LAYOUT, () => () => {
        throw new Error('on the way out')
      })

      return null
    })
    mount(h(Leaves, null), el)()
    expect(said()).toContain('on the way out')
  })
})

describe('renders', () => {
  it('a parent before its child, and each once', async () => {
    const sets: ((n: number) => void)[] = []
    const Child = component((x, props) => {
      const [n, set] = state(x, 0)
      sets[1] = set
      log.push(`child ${(props as { from: number }).from}${n}`)

      return null
    })
    const Parent = component((x) => {
      const [n, set] = state(x, 0)
      sets[0] = set
      log.push(`parent ${n}`)

      return h(Child, { from: n })
    })
    mount(h(Parent, null), el)
    log = []
    sets[1]!(1)
    sets[0]!(1)
    await settled()
    expect(log).toEqual(['parent 1', 'child 11'])
  })

  it('a state that is back at what was shown asks for nothing', async () => {
    let set!: (n: number) => void
    const App = component((x) => {
      const [n, setN] = state(x, 0)
      set = setN
      log.push(`body ${n}`)

      return null
    })
    mount(h(App, null), el)
    set(1)
    set(0)
    await settled()
    expect(log).toEqual(['body 0'])
  })

  it('a state set while others render waits for the end of that pass', async () => {
    let set!: (n: number) => void
    const Top = component((x) => {
      const [n, setN] = state(x, 0)
      set = setN

      return h('b', null, String(n))
    })
    const Sets = component((x) => {
      const [n, setN] = state(x, 0)
      set(n + 1)
      effect(x, LAYOUT, () => n < 2 && setN(n + 1))

      return null
    })
    mount(h(Fragment, null, h(Top, null), h(Sets, null)), el)
    await settled()
    await settled()
    expect(el.textContent).toBe('3')
  })

  it.each([
    { mode: 'development', most: 50, said: 'Stopped <Component> after 50 renders' },
    { mode: 'production', most: 50, said: 'Stopped a component after 50 renders' },
    { mode: 'production', most: 100, said: 'Stopped a component after 100 renders' },
  ])('stops a component that never settles: $mode, $most', async ({ mode, most, said: text }) => {
    vi.stubEnv('NODE_ENV', mode)
    let bodies = 0
    const App = component((x) => {
      bodies++
      // The mark of a layer whose components may render more than once in a pass.
      if (most > 50) x.turn = () => false
      const [n, set] = state(x, 0)
      effect(x, LAYOUT, () => set(n + 1))

      return null
    })
    mount(h(App, null), el)
    await settled()
    vi.unstubAllEnvs()
    expect(bodies).toBe(most + 1)
    expect(said()).toContain(text)
  })

  it('a chain of many components, where each asks the next one, comes to its end', async () => {
    const sets: ((n: number) => void)[] = []
    const Row = component((x, props) => {
      const { i } = props as { i: number }
      const [n, set] = state(x, 0)
      sets[i] = set
      effect(x, LAYOUT, () => n === 1 && sets[i + 1]?.(1))

      return String(n)
    })
    mount(h(Fragment, null, ...Array.from({ length: 120 }, (_, i) => h(Row, { i }))), el)
    sets[0]!(1)
    await settled()
    expect(el.textContent).toBe('1'.repeat(120))
  })

  it('a signal that the body reads asks for a render, until the component is gone', async () => {
    const n = signal(0)
    const App = component(() => {
      log.push(`body ${n()}`)

      return null
    })
    const stop = mount(h(App, null), el)
    n.set(1)
    await settled()
    n.set(2)
    stop()
    n.set(3)
    await settled()
    expect(log).toEqual(['body 0', 'body 1'])
  })

  it('an error: the first render throws, a later one goes to the console', async () => {
    let set!: (bad: boolean) => void
    const App = component((x) => {
      const [bad, setBad] = state(x, false)
      set = setBad
      if (bad) throw new Error('no')

      return 'fine'
    })
    mount(h(App, null), el)
    set(true)
    await settled()
    expect(el.textContent).toBe('fine')
    expect(said()).toContain('no')
  })
})

describe('what a layer like Vue asks for', () => {
  it('a component with a turn of its own does that first, and a parent that it asks comes before it', async () => {
    const n = signal(0)
    let child!: CompatInstance
    const Child = component((x, props) => {
      child = x
      log.push(`child ${(props as { from: number }).from}`)

      return null
    })
    const Parent = component(() => {
      log.push(`parent ${n()}`)

      return h(Child, { from: n() })
    })
    mount(h(Parent, null), el)
    log = []
    child.turn = () => {
      log.push('turn')
      n.set(1)

      return false
    }
    takeTurn(child)
    await settled()
    expect(log).toEqual(['turn', 'parent 1', 'child 1'])
  })

  it.each([
    ['renders again in the pass that runs, when it has a turn', true, ['a1', 'turn', 'a2', 'b', 'effect 1', 'effect 2']],
    ['waits for the next pass without one', false, ['a1', 'turn', 'b', 'effect 1', 'a2', 'effect 2']],
  ])('one that has rendered and is asked again %s', async (_, hasTurn, expected) => {
    const [a, b] = [signal(0), signal(0)]
    const A = component((x) => {
      if (hasTurn) x.turn = () => false
      const n = a()
      log.push(`a${n}`)
      effect(x, LAYOUT, () => log.push(`effect ${n}`))

      return null
    })
    const B = component((x) => {
      if (b()) log.push('b')
      x.turn = () => {
        if (a.peek() === 1) {
          log.push('turn')
          a.set(2)
          // As a layer does whose watchers hear of a write at once.
          _tellAskers()
        }

        return false
      }

      return null
    })
    mount(h(Fragment, null, h(A, null), h(B, null)), el)
    log = []
    b.set(1)
    a.set(1)
    await settled()
    expect(log).toEqual(expected)
  })

  it('something outside of the components has its turn before all of them', async () => {
    const n = signal(0)
    const outside: Turn = {
      id: 0,
      asked: [],
      pass: 0,
      turn: () => {
        log.push('outside')

        return log.length < 2
      },
    }
    const App = component(() => {
      log.push(`body ${n()}`)

      return null
    })
    mount(h(App, null), el)
    log = []
    n.set(1)
    takeTurn(outside)
    await settled()
    expect(log).toEqual(['outside', 'outside', 'body 1'])
  })

  it('a child that needs no render for the new props of its parent says so', async () => {
    const n = signal(0)
    const Child = component((x, props) => {
      const { from } = props as { from: number }
      x.skip = (given) => given.from === from
      log.push(`child ${from}`)

      return null
    })
    mount(h(component(() => h(Child, { from: Math.floor(n() / 2) })), null), el)
    for (const next of [1, 2, 3]) {
      n.set(next)
      await settled()
    }
    expect(log).toEqual(['child 0', 'child 1'])
  })

  it('an effect of nobody runs at the end of the pass, or by itself', async () => {
    const queue = (text: string): void => queueEffect({ when: LAYOUT, owner: null, fn: () => void log.push(text) })
    queue('alone')
    expect(log).toEqual([])
    await settled()
    const App = component((x) => {
      queue('queued')
      effect(x, INSERTION, () => log.push('insertion'))
      log.push('body')

      return null
    })
    mount(h(App, null), el)
    expect(log).toEqual(['alone', 'body', 'insertion', 'queued'])
  })

  it('a ref that is called again after each render, and ends with the element', async () => {
    const n = signal(0)
    const App = component(() => {
      const now = n()
      const ref = (): (() => void) => {
        log.push(`ref ${now}`)

        return Object.assign(() => void log.push(`end ${now}`), { last: true })
      }

      return h('b', { ref })
    })
    const stop = mount(h(App, null), el)
    n.set(1)
    await settled()
    stop()
    expect(log).toEqual(['ref 0', 'ref 1', 'end 1'])
  })

  it('refs that are set before the effects of all components', () => {
    const Child = component((x) => {
      effect(x, LAYOUT, () => log.push('effect'))

      return null
    })
    const ref = (at: object): (() => void) => Object.assign(() => void log.push('ref'), at)
    const App = component((_, props) => h('b', props, h(Child, null)))
    mount(h(App, { ref: ref({}) }), el)
    mount(h(App, { ref: ref({ when: INSERTION }) }), el)
    expect(log).toEqual(['effect', 'ref', 'ref', 'effect'])
  })

  describe('setUp', () => {
    const [n, outside] = [signal(0), signal(0)]

    /** A function that the setup gives back renders from then on. Any other body runs again as a whole. */
    const Page = (setup: () => VNodeChild): ComponentFn =>
      component((x) => {
        const view = x.hooks[0] as (() => VNodeChild) | undefined
        const out = view ? view() : setUp(x, setup)
        x.hooks[0] ??= typeof out === 'function' ? out : setup

        return typeof out === 'function' ? (out as () => VNodeChild)() : out
      })

    const setup = (): (() => string) => {
      log.push('setup')
      follow(() => void log.push(`follows ${outside()}`))
      onMount(() => {
        log.push('mount')

        return () => void log.push('end')
      })

      return () => String(n())
    }

    beforeEach(() => {
      n.set(0)
      outside.set(0)
    })

    it.each<[string, () => VNodeChild, string[]]>([
      ['lasts with a render function', setup, ['setup', 'follows 0', 'mount', 'follows 1', 'end']],
      [
        'belongs to its run without one',
        () => setup()(),
        ['setup', 'follows 0', 'mount', 'setup', 'follows 0', 'end', 'mount', 'follows 1', 'end'],
      ],
    ])('what the first run makes %s', async (_, body, expected) => {
      const stop = mount(h(Page(body), null), el)
      n.set(1)
      await settled()
      expect(el.textContent).toBe('1')
      outside.set(1)
      stop()
      outside.set(2)
      expect(log).toEqual(expected)
    })

    it('leaves nothing when it throws', () => {
      const Throws = Page(() => {
        setup()
        throw new Error('no')
      })
      mount(h(Throws, null), el)
      expect(said()).toContain('threw during setup: Error: no')
      outside.set(1)
      expect(log).toEqual(['setup', 'follows 0'])
    })

    it('is only the body on a server', async () => {
      expect(await renderToString(h(Page(setup), null))).toContain('0')
      expect(log).not.toContain('mount')
    })
  })
})

describe('components of Pyreon', () => {
  const pyreon = (f: (props: never) => unknown): ComponentFn => nativeCompat(f as ComponentFn)
  const Tab = pyreon((props: { open: () => boolean; children?: VNodeChild }) =>
    () => (props.open() ? props.children : null))
  const target = document.createElement('section')

  it.each<[string, (i: number) => VNodeChild]>([
    ['children', (i) => h(Show, { when: true }, a(`${i}`))],
    ['a list of children', (i) => h(Show, { when: true }, a(`${i}`), a(`${i}`))],
    ['an element in a prop', (i) => h(Show, { when: false, fallback: a(`${i}`) }, 'x')],
    ['Match', (i) => h(Switch, null, h(Match, { when: false }, 'x'), h(Match, { when: true }, a(`${i}`)))],
    ['only one Match', (i) => h(Switch, null, h(Match, { when: true }, a(`${i}`)))],
    ['Match in a list', (i) => h(Switch, null, [1, 2].map((n) => h(Match, { when: n === 2 }, a(`${i}`))))],
    ['Match in one of two lists', (i) => h(Switch, null, [h(Match, { when: false }, 'x')], [h(Match, { when: true }, a(`${i}`))])],
    ['Match in a fragment', (i) => h(Switch, null, h(Fragment, null, h(Match, { when: true }, a(`${i}`))))],
    ['Match in a list in a fragment', (i) => h(Switch, null, h(Fragment, null, [h(Match, { when: true }, a(`${i}`))]))],
    ['Transition', (i) => h(Transition, { name: 'fade', show: () => true }, h('p', null, a(`${i}`)))],
    ['KeepAlive', (i) => h(KeepAlive, { active: () => true }, a(`${i}`))],
    ['Portal', (i) => Portal({ target, children: a(`${i}`) })],
    ['Show in Show', (i) => h(Show, { when: true }, h(Show, { when: true }, a(`${i}`)))],
  ])('keeps what is inside: %s', async (_what, view) => {
    target.textContent = ''
    const seen: string[] = []
    const stop = await show(views(3, (i) => h('div', null, view(i))), () => {
      seen.push(el.textContent! + target.textContent)
    })
    expect(seen[0]).toContain('0')
    expect(seen[2]).toBe(seen[0]!.replaceAll('0', '2'))
    expect(log.filter((line) => line.startsWith('-'))).toEqual([])
    stop()
    expect([html(), target.textContent]).toEqual(['', ''])
    expect(log.filter((line) => line.startsWith('-'))).toHaveLength(log.length / 2)
  })

  describe('Portal', () => {
    const one = document.createElement('section')
    const two = document.createElement('section')
    const text = () => [one.textContent, two.textContent]
    const run = async (n: number, view: (i: number) => VNodeChild) => {
      const seen: (string | null)[][] = []
      const stop = await show(views(n, (i) => h('div', null, view(i))), () => void seen.push(text()))
      stop()
      expect(text()).toEqual(['', ''])

      return seen
    }

    it.each<[string, (el: Element) => Element | (() => Element)]>([
      ['an element', (to) => to],
      ['a function', (to) => () => to],
    ])('moves its content when the target is another one, and only then: %s', async (_what, target) => {
      const seen = await run(4, (i) => Portal({ target: target(i < 2 ? one : two), children: a('x') }))
      expect(seen).toEqual([['x1', ''], ['x1', ''], ['', 'x2'], ['', 'x2']])
    })

    it('shows other children in place, and keeps the ones that stay', async () => {
      const seen = await run(3, (i) =>
        Portal({ target: one, children: [a('x', 'x'), i === 1 ? h('b', { key: 'b' }, 'b') : a('y', `y${i}`)] }))
      expect(seen).toEqual([['x1y2', ''], ['x1b', ''], ['x1y3', '']])
    })
  })

  it('its props are live, a handler is the last one', async () => {
    const Label = pyreon((props: { text: string; onPress: () => void }) =>
      h('button', { onClick: () => props.onPress() }, () => props.text))
    let node!: HTMLElement
    await show(views(2, (i) => h(Label, { text: `t${i}`, onPress: () => log.push(`${i}`) })), () => {
      node ??= el.querySelector('button')!
      node.click()
      expect(el.querySelector('button')).toBe(node)
    })
    expect(node.textContent).toBe('t1')
    expect(log).toEqual(['0', '1'])
  })

  it('new children that nobody shows are read when they are', async () => {
    const open = signal(false)
    await show(views(2, (i) => h(Tab, { open: () => open() }, a(`${i}`))))
    expect(el.textContent).toBe('')
    open.set(true)
    expect(el.textContent).toBe('11')
    open.set(false)
    expect(log).toEqual(['+11', '-11'])
  })

  it('starts again when it gets a prop it did not have, or another list function', async () => {
    const Id = pyreon(() => h('b', null, String(++ids)))
    await show([() => h(Id, null), () => h(Id, null), () => h(Id, { extra: 1 })], (i) => {
      expect(el.textContent).toBe(['1', '1', '2'][i])
    })
    const rows = (i: number) =>
      h(For as unknown as symbol, { each: () => ['x'], by: (row: string) => row, children: (row: string) => a(`${row}${i}`) })
    await show(views(2, rows))
    expect(html()).toContain('<i>x14</i>')
  })

  it('a portal goes to its new target', async () => {
    const other = document.createElement('section')
    await show([
      () => Portal({ target, children: a('p') }),
      () => Portal({ target: other, children: a('p') }),
    ])
    expect([target.textContent, other.textContent]).toEqual(['', 'p2'])
  })

  it('elements that the factory of Pyreon made: children apart, props that are live', async () => {
    const n = signal(0)
    const Box = pyreon((props: { text: string; children?: VNodeChild }) => coreH('b', { title: () => props.text }, props.children))
    let render!: () => void
    let round = 0
    const App = component((x) => {
      render = () => x.scheduleRerender()
      const now = ++round
      const live = Object.defineProperty({}, 'lang', { enumerable: true, get: () => `${now}.${n()}` })

      return coreH(Box, { text: _rp(() => `${now}.${n()}`) as unknown as string }, coreH('i', live), coreH(Named, { name: `${now}` }))
    })
    mount(h(App, null), el)
    const node = el.querySelector('b')!
    const seen = () => [node.title, el.querySelector('i')!.lang, el.textContent]
    expect(seen()).toEqual(['1.0', '1.0', '11'])
    n.set(1)
    expect(seen()).toEqual(['1.1', '1.1', '11'])
    render()
    await settled()
    expect(seen()).toEqual(['2.1', '2.1', '21'])
    n.set(2)
    expect(seen()).toEqual(['2.2', '2.2', '21'])
    expect(el.querySelector('b')).toBe(node)
  })

  it('an accessor as a child is mounted as it is', async () => {
    const n = signal(1)
    await show([() => h('p', null, 'n', () => n()), () => h('p', null, 'm', () => n())])
    n.set(2)
    expect(el.textContent).toBe('m2')
  })
})

describe('a server render', () => {
  it('runs the body once, and no effect; a state set by the body is noted for the layer', async () => {
    const asked: number[] = []
    const App = component((x) => {
      const [count, set] = state(x, 0)
      log.push(`body ${count}`)
      effect(x, INSERTION, () => log.push('insertion'))
      effect(x, LAYOUT, () => log.push('layout'))
      effect(x, PASSIVE, () => log.push('passive'))
      set(count + 1)
      asked.push(x.asked.length)

      return h('p', null, String(count))
    })

    expect(await renderToString(h(App, null))).toContain('<p>0</p>')
    await settled()
    expect(log).toEqual(['body 0'])
    expect(asked).toEqual([1])
  })
})

describe('hydration', () => {
  it('takes over every node of the server, and updates them afterwards', async () => {
    const App = component((x) => {
      const [n, set] = state(x, 0)

      return h(Fragment, null, h('button', { onClick: () => set(n + 1) }, 'n', n), [a('x', 'x'), null, 't'], h(Show, { when: true }, h('b', null, n)))
    })
    el.innerHTML = '<button>n<!--t-->0</button><i>x<!--t-->1</i>t<b>0</b>'
    const nodes = [...el.querySelectorAll('*')]
    const stop = hydrateRoot(el, h(App, null))
    expect([...el.querySelectorAll('*')].every((node, i) => node === nodes[i])).toBe(true)
    el.querySelector('button')!.click()
    await settled()
    expect([...el.querySelectorAll('*')].every((node, i) => node === nodes[i])).toBe(true)
    expect(el.textContent).toBe('n1x1t1')
    stop()
    expect(html()).toBe('')
  })
})
