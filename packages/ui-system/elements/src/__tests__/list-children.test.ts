/**
 * What a child of a `List` is, wherever it stands: alone, among others, in an array or in a fragment, and handed on by a
 * component. Each case is one source, written with `h()` and compiled by both halves of the compiler, for the browser
 * and for the server.
 */
import { createContext, h, onMount, onUnmount, provide, useContext } from '@pyreon/core'
import type { Props, VNodeChild } from '@pyreon/core'
import { effect, onCleanup, type Signal, signal } from '@pyreon/reactivity'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compile, page, type Scope, type Written } from './_compiled-app'

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const show = (vnode: VNodeChild): HTMLElement => {
  const root = document.body.appendChild(document.createElement('div'))
  stops.push(mount(vnode, root))

  return root
}

/** The page without the comments, which differ between the ways to write it. */
const html = (root: Element) => root.innerHTML.replace(/<!--.*?-->/g, '')

/** Reads its props, so it fails when it is called without any. */
const Row = (props: Props) => h('b', null, String(props.at ?? 'row'))

const BROWSER = ['h()', 'client', 'client, JS'] as const
const SERVER = ['h()', 'server', 'server, JS'] as const

/** `none`: neither prop. `props`: `itemProps`. `wrap`: `wrapComponent`. */
const GIVEN = {
  none: '',
  props: 'itemProps={(_, { position }) => ({ at: position })}',
  wrap: 'wrapComponent="li" wrapProps={(_, { position, last }) => ({ title: position + (last ? " last" : "") })}',
}

const row = { none: '<b>row</b>', props: '<b>1</b>', wrap: '<li title="1 last"><b>row</b></li>' }

const rows = {
  none: '<b>row</b><b>row</b>',
  props: '<b>1</b><b>2</b>',
  wrap: '<li title="1"><b>row</b></li><li title="2 last"><b>row</b></li>',
}

const CASES: { name: string; child: string; want: Record<keyof typeof GIVEN, string> }[] = [
  { name: 'one component', child: '{Row}', want: row },
  { name: 'two components', child: '{Row}{Row}', want: rows },
  { name: 'an array of components', child: '{[Row, Row]}', want: rows },
  { name: 'a fragment of components', child: '<>{Row}{Row}</>', want: rows },
  { name: 'a function that gives a component', child: '{() => Row}', want: row },
  { name: 'a function that gives components', child: '{() => [Row, Row]}', want: rows },
  { name: 'a condition', child: '{yes() ? Row : null}', want: row },
  {
    name: 'an element and a function that gives components: two places',
    child: '<i>x</i>{() => [Row, Row]}',
    want: {
      none: '<i>x</i><b>row</b><b>row</b>',
      props: '<i>x</i><b>2</b><b>2</b>',
      wrap: '<li title="1"><i>x</i></li><li title="2 last"><b>row</b><b>row</b></li>',
    },
  },
  {
    name: 'an element and a fragment of components: two places',
    child: '<i>x</i><>{Row}{Row}</>',
    want: {
      none: '<i>x</i><b>row</b><b>row</b>',
      props: '<i>x</i><b>2</b><b>2</b>',
      wrap: '<li title="1"><i>x</i></li><li title="2 last"><b>row</b><b>row</b></li>',
    },
  },
  {
    name: 'a condition that gives a fragment, beside an element',
    child: '<i>x</i>{yes() ? <>{Row}{Row}</> : null}',
    want: {
      none: '<i>x</i><b>row</b><b>row</b>',
      props: '<i>x</i><b>2</b><b>2</b>',
      wrap: '<li title="1"><i>x</i></li><li title="2 last"><b>row</b><b>row</b></li>',
    },
  },
  { name: 'a fragment in a fragment', child: '<><>{Row}</>{Row}</>', want: rows },
  {
    name: 'one element',
    child: '<i>x</i>',
    want: { none: '<i>x</i>', props: '<i>x</i>', wrap: '<li title="1 last"><i>x</i></li>' },
  },
  {
    name: 'a component that is made already',
    child: '<Row at="own" />',
    want: { none: '<b>own</b>', props: '<b>own</b>', wrap: '<li title="1 last"><b>own</b></li>' },
  },
  { name: 'the number 0', child: '{0}', want: { none: '0', props: '0', wrap: '<li title="1 last">0</li>' } },
  { name: 'nothing', child: '{null}', want: { none: '', props: '', wrap: '' } },
]

describe.each(CASES)('$name', ({ child, want }) => {
  describe.each(Object.keys(GIVEN) as (keyof typeof GIVEN)[])('%s', (given) => {
    const scope = { Row, yes: () => true }
    /** Written into the list, and handed on to it by a component. */
    const sources = [
      `const App = () => <List ${GIVEN[given]}>${child}</List>`,
      `const Mine = (props) => <List ${GIVEN[given]}>{props.children}</List>; const App = () => <Mine>${child}</Mine>`,
    ]

    it('in the browser', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      for (const written of BROWSER) for (const source of sources) expect(html(show(h(compile(source, scope, written), null)))).toBe(want[given])
    })

    it('on the server, and the browser takes the page over as it is', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const reports: unknown[] = []
      stops.push(onHydrationMismatch((report) => reports.push(report)))
      for (const [index, written] of SERVER.entries()) {
        for (const source of sources) {
          const text = await renderToString(h(compile(source, scope, written), null))
          expect(html(page(text))).toBe(want[given])
          const root = document.body.appendChild(page(text))
          const before = [...root.querySelectorAll('*')]
          stops.push(hydrateRoot(root, h(compile(source, scope, BROWSER[index]!), null)))
          expect(html(root)).toBe(want[given])
          expect([...root.querySelectorAll('*')].every((el, at) => el === before[at])).toBe(true)
        }
      }
      expect(reports).toEqual([])
    })
  })
})

describe.each(BROWSER)('what changes later, %s', (written: Written) => {
  /** What the compiler makes a function of is written as one for `h()`. */
  const child = (value: string) => (written === 'h()' ? `{() => ${value}}` : `{${value}}`)
  const setup = (source: string, scope: Scope) => show(h(compile(`const App = () => ${source}`, scope, written), null))
  const settled = () => Promise.resolve()

  it.each([
    ['alone', (one: string) => `<List>${one}</List>`],
    ['among others', (one: string) => `<List><i>x</i>${one}</List>`],
    ['alone in a wrapper', (one: string) => `<List wrapComponent="li">${one}</List>`],
    ['among others in a wrapper', (one: string) => `<List wrapComponent="li"><i>x</i>${one}</List>`],
    ['among others, with itemProps', (one: string) => `<List itemProps={{ at: 'given' }}><i>x</i>${one}</List>`],
  ])('a condition follows its signal, %s', async (_name, around) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ready = signal(false)
    const root = setup(around(child('ready() ? <b>done</b> : <u>wait</u>')), { ready })
    expect(html(root)).toContain('<u>wait</u>')
    ready.set(true)
    await settled()
    expect(html(root)).toContain('<b>done</b>')
    expect(root.querySelector('u')).toBeNull()
    ready.set(false)
    await settled()
    expect(html(root)).toContain('<u>wait</u>')
    expect(root.querySelector('b')).toBeNull()
  })

  it('a wrapper among others keeps its element, and what else is in it', async () => {
    const name = signal('Ada')
    const root = setup(`<List wrapComponent="li"><input />${child('name()')}</List>`, { name })
    const before = [...root.querySelectorAll('li, input')]
    expect(html(root)).toBe('<li><input></li><li>Ada</li>')
    name.set('Linus')
    await settled()
    expect(html(root)).toBe('<li><input></li><li>Linus</li>')
    expect([...root.querySelectorAll('li, input')]).toEqual(before)
  })

  it('a component that takes the place of another gets the props', async () => {
    const which = signal(0)
    const other = (props: Props) => h('u', null, String(props.at))
    const root = setup(`<List itemProps={{ at: 'given' }}>${child('which() === 0 ? Row : other')}</List>`, { other, Row, which })
    expect(html(root)).toBe('<b>given</b>')
    which.set(1)
    await settled()
    expect(html(root)).toBe('<u>given</u>')
  })

  it.each([
    ['List', (one: string) => `<List>${one}</List>`],
    ['List with a wrapper', (one: string) => `<List wrapComponent="li"><i>x</i>${one}</List>`],
    ['Util', (one: string) => `<Util className="hot">${one}</Util>`],
  ])('two components without parameters at one place do not share their state, %s', async (_name, around) => {
    const isOne = signal(true)
    const states: Record<string, Signal<string>> = {}
    const made = (tag: string) => () => {
      const state = signal(`new ${tag}`)
      states[tag] = state

      return h(tag, null, () => state())
    }
    const root = setup(around(child('isOne() ? One : Two')), { isOne, One: made('b'), Two: made('s') })
    const text = (tag: string) => root.querySelector(tag)?.textContent
    states.b!.set('used')
    await settled()
    expect([text('b'), text('s')]).toEqual(['used', undefined])
    isOne.set(false)
    await settled()
    expect([text('b'), text('s')]).toEqual([undefined, 'new s'])
    states.s!.set('used')
    isOne.set(true)
    await settled()
    expect([text('b'), text('s')]).toEqual(['new b', undefined])
  })

  it('a component whose parameter has a default gets the props with a displayName, or as `component`', () => {
    const Item = (props: Props = {}) => h('b', null, String(props.at))
    const Named = Object.assign((props: Props = {}) => h('b', null, String(props.at)), { displayName: 'Named' })
    expect(html(setup('<List itemProps={{ at: 1 }}>{[Item]}</List>', { Item }))).toBe('<b>undefined</b>')
    expect(html(setup('<List itemProps={{ at: 1 }}>{[Named]}</List>', { Named }))).toBe('<b>1</b>')
    expect(html(setup('<List data={[{ id: 1 }]} component={Item} itemProps={{ at: 1 }} />', { Item }))).toBe('<b>1</b>')
  })

  it('the hooks of a component without parameters run, wherever it stands', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const calls: string[] = []
    const Line = () => {
      onMount(() => {
        calls.push('here')
      })
      onUnmount(() => {
        calls.push('gone')
      })

      return h('hr', null)
    }
    for (const source of ['<List>{Line}</List>', '<List>{[Line]}</List>', '<List wrapComponent="li">{Line}</List>', '<List itemProps={{ at: 1 }}>{[Line]}</List>']) {
      const root = document.body.appendChild(document.createElement('div'))
      const stop = mount(h(compile(`const App = () => ${source}`, { Line }, written), null), root)
      await settled()
      expect(root.querySelectorAll('hr')).toHaveLength(1)
      stop()
      expect([source, ...calls.splice(0)]).toEqual([source, 'here', 'gone'])
    }
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(['<List>{Late}</List>', '<List itemProps={{ at: 1 }}><i>x</i>{Late}</List>', '<Util className="hot">{Late}</Util>'])(
    'an async component without parameters: %s',
    async (source) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const Late = async () => {
        await Promise.resolve()

        return h('b', null, 'late')
      }
      const root = setup(source, { Late })
      await vi.waitFor(() => expect(root.querySelector('b')?.textContent).toBe('late'))
      expect(html(page(await renderToString(h(compile(`const App = () => ${source}`, { Late }, 'server'), null))))).toContain('<b>late</b>')
    },
  )

  it('a list that was changed in place is shown again', async () => {
    const all = signal<VNodeChild[]>([h('b', null, 'a')])
    const root = setup(`<List>${child('all()')}</List>`, { all })
    all.peek().push(h('b', null, 'b'))
    all.trigger()
    await settled()
    expect(html(root)).toBe('<b>a</b><b>b</b>')
  })

  it.each([
    '<List>{Panel}</List>',
    '<List><i/>{Panel}</List>',
    '<List itemProps={{ at: 1 }}><i/>{Panel}</List>',
    '<List wrapComponent="li"><i/>{Panel}</List>',
    '<Util className="hot">{Panel}</Util>',
    '<Overlay isOpen type="modal" trigger={<i>t</i>}>{Panel}</Overlay>',
  ])('what a function sets up ends when it runs again, and with the page: %s', async (source) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const turn = signal(0)
    const clock = signal(0)
    const ended: number[] = []
    let runs = 0

    const Panel = () => {
      const mine = turn()
      onCleanup(() => ended.push(mine))
      effect(() => {
        clock()
        runs++
      })

      return h('hr', null)
    }
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(h(compile(`const App = () => ${source}`, { Panel }, written), null), root)
    await settled()
    for (const next of [1, 2, 3]) {
      turn.set(next)
      await settled()
    }
    expect(ended).toEqual([0, 1, 2])
    runs = 0
    clock.set(1)
    await settled()
    expect(runs).toBe(1)
    stop()
    expect(ended).toEqual([0, 1, 2, 3])
    clock.set(2)
    await settled()
    expect(runs).toBe(1)
  })

  it.each([
    ['List', (rows: string) => `<List wrapComponent="li">${rows}</List>`],
    ['List with itemProps', (rows: string) => `<List wrapComponent="li" itemProps={{ at: 1 }}>${rows}</List>`],
    ['Iterator', (rows: string) => `<Iterator wrapComponent="li">${rows}</Iterator>`],
  ])('rows with keys in wrappers show their new text: %s', async (_name, around) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rows = signal([{ id: 1, text: 'one' }, { id: 2, text: 'two' }])
    const Line = (props: Props) => h('b', null, String(props.text))
    const root = setup(around(child('rows().map((row) => <Line key={row.id} text={row.text} />)')), { Line, rows })
    const texts = () => [...root.querySelectorAll('b')].map((el) => el.textContent)
    expect(texts()).toEqual(['one', 'two'])
    rows.set([{ id: 2, text: 'TWO' }, { id: 1, text: 'ONE' }])
    await settled()
    expect(texts()).toEqual(['TWO', 'ONE'])
  })

  it.each([
    ['<List>{Step}</List>', (text: string) => `<b>${text}</b>`],
    ['<List><i/>{Step}</List>', (text: string) => `<i></i><b>${text}</b>`],
    ['<List wrapComponent="li">{Step}</List>', (text: string) => `<li><b>${text}</b></li>`],
    ['<Util className="hot">{Step}</Util>', (text: string) => `<b class="hot">${text}</b>`],
  ])('a function that changes a signal it has read shows the new value: %s', async (source, page) => {
    const step = signal(0)
    const ended: number[] = []

    const Step = () => {
      const now = step()
      onCleanup(() => ended.push(now))
      if (now % 2 === 0) step.set(now + 1)

      return h('b', null, now)
    }
    const root = setup(source, { Step })
    await settled()
    expect(html(root)).toBe(page('1'))
    step.set(2)
    await settled()
    expect(html(root)).toBe(page('3'))
    expect(ended).toEqual([0, 1, 2])
  })

  it.each(['<List>{Given}</List>', '<List itemProps={{ at: 1 }}><i/>{Given}</List>', '<List wrapComponent="li">{Given}</List>', '<Util className="hot">{Given}</Util>'])(
    'what a function provides is for its child only, and the value of now: %s',
    async (source) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const Place = createContext('outside')
      const turn = signal(0)
      const Reader = (_props: Props) => h('b', null, useContext(Place))

      const Given = () => {
        provide(Place, `given ${turn()}`)

        return h('p', null, h(Reader, null))
      }
      const scope = { Given, Reader, turn }
      const around = `<>${source}${child('turn() === 0 ? null : <Reader />')}</>`
      const shown = (root: Element) => [...root.querySelectorAll('b')].map((b) => b.textContent)
      const root = setup(around, scope)
      expect(shown(root)).toEqual(['given 0'])
      turn.set(1)
      await settled()
      expect(shown(root)).toEqual(['given 1', 'outside'])
      const onServer = written === 'client, JS' ? 'server, JS' : written === 'client' ? 'server' : 'h()'
      expect(shown(page(await renderToString(h(compile(`const App = () => ${around}`, scope, onServer), null))))).toEqual(['given 1', 'outside'])
    },
  )

  it('children win over data, and children that are nothing do not', async () => {
    const some = signal<string | null>(null)
    const root = setup(`<List data={['a']} component="b">${child('some()')}</List>`, { some })
    expect(html(root)).toBe('<b>a</b>')
    some.set('child')
    await settled()
    expect(html(root)).toBe('child')
  })
})

it('what a function sets up on the server ends with the request, also when it fails', async () => {
  const clock = signal(0)
  let runs = 0

  const watch = () =>
    effect(() => {
      clock()
      runs++
    })

  const Panel = () => {
    watch()

    return h('hr', null)
  }

  const Broken = () => {
    watch()
    throw new Error('broken')
  }
  const app = (source: string) => h(compile(`const App = () => ${source}`, { Broken, Panel }, 'server'), null)
  expect(html(page(await renderToString(app('<List>{Panel}</List>'))))).toBe('<hr>')
  await expect(renderToString(app('<List>{Broken}</List>'))).rejects.toThrow('broken')
  runs = 0
  clock.set(1)
  expect(runs).toBe(0)
})

it.each([0, 1])('a function that throws in run %s: the boundary shows it, and what it had set up is over', async (failing) => {
  const clock = signal(0)
  const turn = signal(0)
  let runs = 0

  const Broken = () => {
    effect(() => {
      clock()
      runs++
    })
    if (turn() === failing) throw new Error('broken')

    return h('hr', null)
  }
  const source = `const App = () => <ErrorBoundary fallback={(error) => <u>{error.message}</u>}><List><i/>{Broken}</List></ErrorBoundary>`
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = show(h(compile(source, { Broken }, 'client'), null))
  turn.set(failing)
  await Promise.resolve()
  expect(html(root)).toBe('<u>broken</u>')
  runs = 0
  clock.set(1)
  expect(runs).toBe(0)
})

it('says how to show each item when a function for it is the child', async () => {
  vi.resetModules()
  const { List } = await import('../index')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const source = `const App = () => <List data={[{ name: 'Ada' }]}>{(item) => <li>{item.name}</li>}</List>`
  for (const written of BROWSER) show(h(compile(source, { List }, written), null))
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] <List data=\{…\}> does not call .* Pass it as `component`/)
})
