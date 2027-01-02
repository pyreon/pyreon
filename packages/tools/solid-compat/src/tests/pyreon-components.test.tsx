/** Components of Pyreon in a Solid app, and components of the app that Pyreon's own ones show, such as the pages of a router. */
import { type ComponentFn, createContext, For as PyreonFor, h, nativeCompat, onMount as onPyreonMount, onUnmount, provide, Show as PyreonShow, useContext, type VNode, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query, queryAll } from '@pyreon/test-utils'
import { batch, createEffect, createSignal, Dynamic, lazy, mergeProps, onCleanup, onMount, render, splitProps } from '../index'
import { jsx } from '../jsx-runtime'

let page: HTMLElement
let log: string[]
let stop: (() => void) | undefined

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
  log = []
})

afterEach(() => {
  stop?.()
  stop = undefined
  page.remove()
})

const text = (): string => page.innerHTML.replaceAll(/<!--.*?-->/g, '')

/** A component of the app that tells what happens to it. */
const Kid = (props: { name: string; n?: number; children?: VNodeChild }) => {
  log.push(`body ${props.name}`)
  onMount(() => log.push(`mount ${props.name} ${page.textContent}`))
  createEffect(() => log.push(`effect ${props.name} ${props.n}`))
  onCleanup(() => log.push(`gone ${props.name}`))

  return <b>{props.name}{props.n}{props.children}</b>
}

describe('a marked component in the JSX of a Solid app', () => {
  it('is mounted as it is, and a component of the app in the layer', () => {
    const Native = nativeCompat((props: { children?: VNodeChild }) => h('div', null, props.children))
    expect(jsx(Native, {}).type).toBe(Native)
    expect(jsx(Kid, { name: 'a' }).type).not.toBe(Kid)
  })

  it('gets live props and children, once', () => {
    const [n, setN] = createSignal(1)
    let bodies = 0
    const Box = nativeCompat((props: { size: number; children?: VNodeChild }) => {
      bodies++

      return h('div', { title: () => `size ${props.size}` }, () => props.size * 10, props.children)
    })
    stop = render(() => <Box size={n()}><i>{n()}</i><Kid name="a" n={n()} /></Box>, page)
    const [italic, bold] = [query(page, 'i'), query(page, 'b')]
    expect(text()).toBe('<div title="size 1">10<i>1</i><b>a1</b></div>')
    setN(2)
    expect(text()).toBe('<div title="size 2">20<i>2</i><b>a2</b></div>')
    expect([bodies, query(page, 'i') === italic, query(page, 'b') === bold]).toEqual([1, true, true])
    expect(log).toEqual(['body a', 'mount a 101a1', 'effect a 1', 'effect a 2'])
  })

  it('shows one expression between its tags as it is now, also when it reads its children once', () => {
    const [n, setN] = createSignal(1)
    const [on, setOn] = createSignal(true)
    const Once = nativeCompat((props: { children?: VNodeChild }) => {
      const { children } = props

      return h('div', null, children)
    })
    const Around = (props: { children?: VNodeChild }) => <Once>{props.children}</Once>
    stop = render(() => <><Once>{n()}</Once><Once>{on() && <Kid name="a" />}</Once><Around>{on() ? 'yes' : 'no'}</Around></>, page)
    expect(text()).toBe('<div>1</div><div><b>a</b></div><div>yes</div>')
    setN(2)
    expect(text()).toBe('<div>2</div><div><b>a</b></div><div>yes</div>')
    setOn(false)
    expect([text(), log.at(-1)]).toEqual(['<div>2</div><div></div><div>no</div>', 'gone a'])
  })

  it('shows the children of a spread as they are now, by whatever way they come', () => {
    const [n, setN] = createSignal(1)
    const Once = nativeCompat((props: { title?: string; children?: VNodeChild }) => h('p', { title: props.title }, props.children))
    type Kids = { children?: VNodeChild }
    const cards = {
      spread: (props: Kids) => <Once {...props} />,
      split: (props: Kids) => { const [, rest] = splitProps(props, []); return <Once {...rest} /> },
      merged: (props: Kids) => { const all = mergeProps({ title: 'all' }, props); return <Once {...all} /> },
      called: (props: Kids) => <Once {...mergeProps(() => props)} />,
      dynamic: (props: Kids) => <Dynamic component={Once} {...props} />,
      'under other children': (props: Kids) => <Once {...props}>{n() * 10}</Once>,
    }
    for (const [name, Card] of Object.entries(cards)) {
      setN(1)
      stop = render(() => <Card>{n() % 2 ? <Kid name={`odd ${n()}`} /> : n()}</Card>, page)
      const [first] = [page.textContent, setN(2)]
      expect([name, first, page.textContent]).toEqual(name === 'under other children' ? [name, '10', '20'] : [name, 'odd 1', '2'])
      stop()
    }
    expect(log.filter((line) => line.startsWith('gone'))).toHaveLength(5)
  })

  it('reads a prop of a spread when it needs it, also one that comes later', () => {
    const [user, setUser] = createSignal<{ name: string }>()
    const Name = nativeCompat((props: { isReady: boolean; name?: string | undefined; title?: string }) => h('p', { title: () => props.title }, () => (props.isReady ? props.name : 'wait')))
    const Handed = (props: { isReady: boolean; name: string }) => <Name {...props} />
    // oxlint-disable-next-line typescript/no-non-null-assertion -- nobody may read it before there is a user
    stop = render(() => <><Handed isReady={!!user()} name={user()!.name} /><Name isReady={!!user()} {...(user() && { name: user()?.name, title: 'late' })} /></>, page)
    expect(text()).toBe('<p>wait</p><p>wait</p>')
    setUser({ name: 'Ann' })
    expect(text()).toBe('<p>Ann</p><p title="late">Ann</p>')
  })

  it('gets such props also when it is loaded later', async () => {
    const [n, setN] = createSignal(1)
    const Later = lazy(async () => ({ default: nativeCompat((props: { title?: string; n?: number }) => h('p', { title: () => props.title }, () => props.n)) }))
    stop = render(() => <Later {...(n() > 1 ? { title: 'late', n: n() } : { n: n() })} />, page)
    await vi.waitFor(() => expect(text()).toBe('<p>1</p>'))
    const before = query(page, 'p')
    setN(2)
    expect([text(), query(page, 'p') === before]).toEqual(['<p title="late">2</p>', true])
  })

  it('may add props to a child of the app that has a spread', () => {
    const [n, setN] = createSignal(1)
    const Adds = nativeCompat((props: { children?: VNodeChild }) => {
      const { children } = props
      const child = (typeof children === 'function' ? (children as () => VNodeChild)() : children) as VNode

      return h(child.type, { ...child.props, title: 'added' })
    })
    const Card = (props: { title?: string; lang?: string; n?: number }) => <p title={props.title} lang={props.lang}>{props.n}</p>
    const given = { title: 'own', lang: 'de' }
    stop = render(() => <><Adds><Card {...given} n={n()} /></Adds><Adds><Card {...(n() > 0 && given)} n={n()} /></Adds></>, page)
    setN(2)
    expect(text()).toBe('<p title="added" lang="de">2</p>'.repeat(2))
  })

  it('gets several children as a list', () => {
    const [n, setN] = createSignal({ click: () => {} })
    const Counts = nativeCompat((props: { children?: VNodeChild }) => h('div', null, () => (props.children as VNodeChild[]).length))
    stop = render(() => <><Counts><button onClick={n().click} />{n().click.name}</Counts><Counts>a{n().click.name}</Counts></>, page)
    setN({ click: () => {} })
    expect(text()).toBe('<div>2</div><div>2</div>')
  })

  it('calls a function that a component of the app hands on', () => {
    const [names, setNames] = createSignal(['a'])
    const Names = (props: { of: string[]; children: (name: string) => VNode }) => <PyreonFor each={() => props.of} by={(name) => name}>{props.children}</PyreonFor>
    stop = render(() => <Names of={names()}>{(name) => <li>{name}</li>}</Names>, page)
    setNames(['b', 'a'])
    expect(text()).toBe('<li>b</li><li>a</li>')
  })

  it('takes components of the app away with it, and its hooks run', () => {
    const [on, setOn] = createSignal(true)
    const Box = nativeCompat((props: { children?: VNodeChild }) => {
      onPyreonMount(() => void log.push('box in'))
      onUnmount(() => void log.push('box out'))

      return h('div', null, props.children)
    })
    stop = render(() => <p>{on() && <Box><Kid name="a" /></Box>}</p>, page)
    expect(log).toEqual(['body a', 'mount a a', 'effect a undefined', 'box in'])
    log = []
    setOn(false)
    expect([text(), log.toSorted()]).toEqual(['<p></p>', ['box out', 'gone a']])
  })

  it('gives its context to the components of the app', () => {
    const Theme = createContext('light')
    const Dark = nativeCompat((props: { children?: VNodeChild }) => {
      provide(Theme, 'dark')

      return props.children
    })
    const Reader = () => <i>{useContext(Theme)}</i>
    stop = render(() => <><Dark><Reader /></Dark><Reader /></>, page)
    expect(text()).toBe('<i>dark</i><i>light</i>')
  })

  it('calls a function of the app for its content: what that makes ends with it', () => {
    const [n, setN] = createSignal(1)
    const [names, setNames] = createSignal(['a', 'b'])
    const Row = (name: string) => {
      onCleanup(() => log.push(`row ${name} gone`))

      return <li>{name}{n()}</li>
    }
    stop = render(() => <ul><PyreonFor each={() => names()} by={(name) => name}>{Row}</PyreonFor></ul>, page)
    const [first] = queryAll(page, 'li')
    setN(2)
    expect(text()).toBe('<ul><li>a2</li><li>b2</li></ul>')
    setNames(['c', 'a'])
    expect([text(), log]).toEqual(['<ul><li>c2</li><li>a2</li></ul>', ['row b gone']])
    expect(queryAll(page, 'li')[1]).toBe(first)
  })

  it('`<Show>` of Pyreon follows a value and an accessor', () => {
    const [on, setOn] = createSignal(false)
    stop = render(() => <><PyreonShow when={on()}><Kid name="a" /></PyreonShow><PyreonShow when={() => on()} fallback="off">on</PyreonShow></>, page)
    expect(text()).toBe('off')
    setOn(true)
    expect(text()).toBe('<b>a</b>on')
    setOn(false)
    expect([text(), log.at(-1)]).toEqual(['off', 'gone a'])
  })
})

describe('a component of the app that one of Pyreon shows', () => {
  it('runs once, with live props, and ends when another one comes', () => {
    const n = signal(1)
    const Second = () => <u>second</u>
    const at = signal<ComponentFn<never>>(Kid)
    const Outlet = nativeCompat(() => {
      const props = {
        name: 'a',
        get n() {
          return n()
        },
      }

      return h('div', null, () => h(at() as ComponentFn, props))
    })
    stop = render(() => <Outlet />, page)
    expect(text()).toBe('<div><b>a1</b></div>')
    const kid = query(page, 'b')
    n.set(2)
    expect([text(), query(page, 'b') === kid]).toEqual(['<div><b>a2</b></div>', true])
    at.set(Second)
    expect(text()).toBe('<div><u>second</u></div>')
    expect(log).toEqual(['body a', 'mount a a1', 'effect a 1', 'effect a 2', 'gone a'])
  })

  it('reads signals of Pyreon like its own, and one update of both is one', () => {
    const total = signal(1)
    const [n, setN] = createSignal(1)
    const Sum = () => {
      createEffect(() => log.push(`sum ${total() + n()}`))

      return <p>{total()} {n()}</p>
    }
    stop = render(() => <Sum />, page)
    batch(() => {
      total.set(2)
      setN(2)
    })
    expect([text(), log]).toEqual(['<p>2 2</p>', ['sum 2', 'sum 4']])
  })
})
