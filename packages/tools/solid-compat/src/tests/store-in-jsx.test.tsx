/** @jsxImportSource @pyreon/solid-compat */
/**
 * A store in JSX in the plain form of Solid, `each={state.items}`. That is read
 * once, so what a part of the page was given has to go on with its place in the
 * store. The files of an app in Solid mode are compiled in the same way.
 */
import {
  createEffect,
  createMemo,
  createStore,
  For,
  Index,
  type JSX,
  mergeProps,
  produce,
  reconcile,
  render,
  Show,
  splitProps,
  unwrap,
} from '../index'

interface Row {
  id: number
  name: string
  tags: string[]
}

interface State {
  items: Row[]
  other: Row[]
  user: { name: string; tags: string[]; address: { city: string } }
}

type Set = (...args: unknown[]) => void

const row = (id: number): Row => ({ id, name: `n${id}`, tags: [`t${id}`] })

const start = (): State => ({
  items: [row(8), row(9)],
  other: [row(5)],
  user: { name: 'Ann', tags: ['x'], address: { city: 'Brno' } },
})

const names = (items: readonly Row[]) => items.map(({ name }) => name).join(' ')

let page: HTMLElement
let remove = () => {}

/** Shows `view` of a new store. */
function show<T extends object = State>(view: (state: T) => unknown, data: T = start() as T): { state: T; set: Set } {
  let made!: { state: T; set: Set }
  const App = () => {
    const [state, set] = createStore(data)
    made = { state, set }

    return view(state) as JSX.Element
  }
  remove = render(() => <App />, page)

  return made
}

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const shown = () => (page.textContent ?? '').replace(/\s+/g, ' ').trim()

beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  remove()
  page.remove()
  remove = () => {}
})

/**
 * What the page shows after a step, for each plain form. A cell that moves with
 * a change to the store or to the compiler is seen here: `behind` are the steps
 * after which the page is not what the state is.
 */
describe('a page in the plain form', () => {
  interface Page {
    items: Row[]
    other: Row[]
    user: { name: string; tags: string[]; address: { city: string } }
    /** A row of `items`. */
    picked: Row
    alone: Row | null
    byId: Record<string, Row>
    grid: number[][]
  }
  const start = (): Page => {
    const items = [row(8), row(9)]

    return {
      items,
      other: [row(5)],
      user: { name: 'Ann', tags: ['x'], address: { city: 'Brno' } },
      picked: items[0] as Row,
      alone: row(9),
      byId: { a: row(3) },
      grid: [[1, 2], [3]],
    }
  }
  const bob = () => ({ name: 'Bob', tags: ['y', 'z'], address: { city: 'Praha' } })
  const aboutUser = ({ name, tags, address }: Page['user']) => `${name} ${tags.join()} ${address.city}`

  // Read in a function, so each read is live.
  const Count = (props: { items: unknown[] }) => <p>{() => props.items.length}</p>
  const Names = (props: { items: Row[] }) => <p>{() => names(props.items)}</p>
  const Name = (props: { row: { name: string } }) => <p>{() => props.row.name}</p>
  const City = (props: { address: { city: string } }) => <p>{() => props.address.city}</p>
  const List = (props: { items: Row[] }) => <For each={props.items}>{(item) => <li>{item.name} </li>}</For>
  const Merged = (props: { items: Row[] }) => {
    const all = mergeProps({ end: '' }, props)

    return <p>{() => names(all.items)}</p>
  }
  const Split = (props: { items: Row[] }) => {
    const [own] = splitProps(props, ['items'])

    return <p>{() => names(own.items)}</p>
  }
  // Read once, when the component is made.
  const CountOnce = (props: { items: unknown[] }) => <p>{props.items.length}</p>
  const NamesOnce = (props: { items: Row[] }) => <p>{names(props.items)}</p>
  const MemoOnce = (props: { items: Row[] }) => {
    const all = createMemo(() => names(props.items))

    return <p>{all()}</p>
  }
  const UserOnce = (props: { user: Page['user'] }) => <p>{aboutUser(props.user)}</p>

  interface View {
    draw: (state: Page) => unknown
    /** What a page shows that is not behind. */
    text: (state: Page) => string
    behind: string
  }
  const ofItems = ({ items }: Page) => names(items)
  const newRows = 'loaded loaded-twice loaded-as-object emptied null-and-loaded undefined-and-loaded filtered'
  const otherList = 'list-of-another-key list-of-another-key-changes list-of-another-key-with-a-change lists-change-places'
  const views: Record<string, View> = {
    '<For each={state.items}>': {
      draw: (state) => <For each={state.items}>{(item) => <li>{item.name} </li>}</For>,
      text: ofItems,
      behind: '',
    },
    '<Index each={state.items}>': {
      draw: (state) => <Index each={state.items}>{(item) => <li>{item().name} </li>}</Index>,
      text: ofItems,
      behind: '',
    },
    '<List items={state.items}>, a <For> in it': { draw: (state) => <List items={state.items} />, text: ofItems, behind: '' },
    '<Names items={state.items}>': { draw: (state) => <Names items={state.items} />, text: ofItems, behind: '' },
    '<Count items={state.items}>': {
      draw: (state) => <Count items={state.items} />,
      text: ({ items }) => String(items.length),
      behind: '',
    },
    'mergeProps in the component': { draw: (state) => <Merged items={state.items} />, text: ofItems, behind: '' },
    'splitProps in the component': { draw: (state) => <Split items={state.items} />, text: ofItems, behind: '' },
    '<List items={state.other}>': { draw: (state) => <List items={state.other} />, text: ({ other }) => names(other), behind: '' },
    '<Name row={state.user}>': { draw: (state) => <Name row={state.user} />, text: ({ user }) => user.name, behind: '' },
    '<City address={state.user.address}>': {
      draw: (state) => <City address={state.user.address} />,
      text: ({ user }) => user.address.city,
      behind: '',
    },
    '<For each={state.user.tags}>': {
      draw: (state) => <For each={state.user.tags}>{(tag) => <li>{tag} </li>}</For>,
      text: ({ user }) => user.tags.join(' '),
      behind: '',
    },
    '<Name row={state.picked}>': { draw: (state) => <Name row={state.picked} />, text: ({ picked }) => picked.name, behind: '' },
    '<Name row={state.picked}> beside the list': {
      draw: (state) => [<List items={state.items} />, '|', <Name row={state.picked} />],
      text: ({ items, picked }) => `${names(items)} |${picked.name}`.trim(),
      behind: '',
    },
    '<Show when={state.alone}>': {
      draw: (state) => <Show when={state.alone}>{(item) => <p>{() => item().name}</p>}</Show>,
      text: ({ alone }) => alone?.name ?? '',
      behind: '',
    },
    '<Count items={Object.keys(state.byId)}>': {
      draw: (state) => <Count items={Object.keys(state.byId)} />,
      text: ({ byId }) => String(Object.keys(byId).length),
      behind: '',
    },
    '<For each={state.grid}>, a <For> in it': {
      draw: (state) => (
        <For each={state.grid}>{(line) => <li><For each={line}>{(cell) => <b>{cell} </b>}</For>/ </li>}</For>
      ),
      text: ({ grid }) => grid.map((line) => `${line.map((cell) => `${cell} `).join('')}/`).join(' '),
      behind: '',
    },
    // Through an index: a row, and what is in it, stays with its data.
    '<Count items={state.grid[0]}>': {
      draw: (state) => <Count items={state.grid[0] ?? []} />,
      text: ({ grid }) => String(grid[0]?.length),
      behind: 'grid-line grid',
    },
    '<For each={state.items[0].tags}>': {
      draw: (state) => <For each={state.items[0]?.tags}>{(tag) => <li>{tag} </li>}</For>,
      text: ({ items }) => (items[0]?.tags ?? []).join(' '),
      behind: `${newRows} updater-of-the-state produce-assigns reconciled ${otherList}`,
    },
    // Values that are read once.
    '{state.items.length}': { draw: (state) => <p>{state.items.length}</p>, text: ({ items }) => String(items.length), behind: `${newRows} spread-with-one-more updater-of-the-state produce-assigns produce-pushes ${otherList}` },
    '{props.items.length}': {
      draw: (state) => <CountOnce items={state.items} />,
      text: ({ items }) => String(items.length),
      behind: `${newRows} spread-with-one-more updater-of-the-state produce-assigns produce-pushes ${otherList}`,
    },
    '{props.items.map(…)}': { draw: (state) => <NamesOnce items={state.items} />, text: ofItems, behind: `${newRows} spread-with-one-more updater-of-the-state produce-assigns produce-pushes reconciled ${otherList} row-name picked-name` },
    '{memo()}': { draw: (state) => <MemoOnce items={state.items} />, text: ofItems, behind: `${newRows} spread-with-one-more updater-of-the-state produce-assigns produce-pushes reconciled ${otherList} row-name picked-name` },
    '{props.user.name}': { draw: (state) => <UserOnce user={state.user} />, text: ({ user }) => aboutUser(user), behind: 'user-merged user-as-object user-by-function user-null-and-back user-tags' },
  }

  type Step = (set: Set, state: Page) => void
  const steps: Record<string, Step[]> = {
    'loaded': [(set) => set('items', [row(1), row(2), row(3)])],
    'loaded-twice': [(set) => set('items', [row(1), row(2)]), (set) => set('items', [row(3)])],
    'loaded-as-object': [(set) => set({ items: [row(1)] })],
    'emptied': [(set) => set('items', [])],
    'null-and-loaded': [(set) => set('items', null), (set) => set('items', [row(1)])],
    'undefined-and-loaded': [(set) => set('items', undefined), (set) => set('items', [row(1)])],
    'filtered': [(set) => set('items', (items: Row[]) => items.filter(({ id }) => id !== 8))],
    'spread-with-one-more': [(set, state) => set('items', [...state.items, row(1)])],
    'updater-of-the-state': [(set) => set((state: Page) => ({ items: state.items.slice(1) }))],
    'produce-assigns': [(set) => set(produce<Page>((state) => void (state.items = [row(1)])))],
    'produce-pushes': [(set) => set(produce<Page>((state) => void state.items.push(row(1))))],
    'reconciled': [(set) => set('items', reconcile([row(1), row(9)]))],
    'list-of-another-key': [(set, state) => set('items', state.other)],
    'list-of-another-key-changes': [(set, state) => set('items', state.other), (set) => set('other', [row(7)])],
    'list-of-another-key-with-a-change': [
      (set) => set(produce<Page>((state) => {
        state.items = state.other
        ;(state.other[0] as Row).name = 'z'
      })),
    ],
    'lists-change-places': [(set, { items, other }) => set({ items: unwrap(other), other: unwrap(items) })],
    'row-name': [(set) => set('items', 0, 'name', 'z')],
    'row-tags': [(set) => set('items', 0, 'tags', ['q', 'r'])],
    'user-merged': [(set) => set('user', bob())],
    'user-as-object': [(set) => set({ user: bob() })],
    'user-by-function': [(set) => set('user', () => bob())],
    'user-null-and-back': [(set) => set('user', null), (set) => set('user', bob())],
    'user-tags': [(set) => set('user', 'tags', ['y', 'z'])],
    'picked-as-object': [(set, state) => set({ picked: state.items[1] })],
    'picked-in-produce': [(set) => set(produce<Page>((state) => void (state.picked = state.items[1] as Row)))],
    'picked-name': [(set) => set('picked', 'name', 'z')],
    'alone-null': [(set) => set('alone', null)],
    'alone-as-object': [(set) => set({ alone: row(4) })],
    'grid-line': [(set) => set('grid', 0, [7, 8, 9])],
    'grid': [(set) => set('grid', [[4], [5, 6]])],
  }

  it.each(Object.entries(views))('%s', async (_name, { draw, text, behind }) => {
    const found: string[] = []
    for (const [name, run] of Object.entries(steps)) {
      const { state, set } = show(draw, start())
      expect(shown()).toBe(text(state))
      for (const step of run) {
        step(set, state)
        await later()
      }
      if (shown() !== text(state)) found.push(name)
      remove()
    }
    expect(found.join(' ')).toBe(behind)
  })
})

describe('a list that is replaced', () => {
  it('shows no rows while there is none', async () => {
    const { set } = show((state) => <For each={state.items} fallback={<p>none</p>}>{(item) => <li>{item.name} </li>}</For>)
    set('items', undefined)
    await later()
    expect(shown()).toBe('none')
    set('items', [row(4)])
    await later()
    expect(shown()).toBe('n4')
  })

  it('makes only the rows that are new', async () => {
    const { state, set } = show((it) => <For each={it.items}>{(item) => <li>{item.name} </li>}</For>)
    const [, second] = page.querySelectorAll('li')
    set('items', [row(1), state.items[1], row(2)])
    await later()
    expect(shown()).toBe('n1 n9 n2')
    expect(page.querySelectorAll('li')[1]).toBe(second)
  })

  it('keeps a row by its key', async () => {
    const { set } = show((state) => <For each={state.items} by={({ id }) => id}>{(item) => <li>{item.name} </li>}</For>)
    const [, second] = page.querySelectorAll('li')
    set('items', [row(9), row(1)])
    await later()
    expect(shown()).toBe('n9 n1')
    expect(page.querySelector('li')).toBe(second)
  })
})

describe('only the place that was written goes on', () => {
  interface Two {
    a: Row[]
    b: Row[]
  }
  const both = (state: Two) => [
    <p><For each={state.a}>{(item) => <i>{item.name} </i>}</For></p>,
    '|',
    <p><For each={state.b}>{(item) => <i>{item.name} </i>}</For></p>,
  ]

  it('the same list under two keys', async () => {
    const shared = [row(1), row(2)]
    const { state, set } = show<Two>(both, { a: shared, b: shared })
    expect(shown()).toBe('n1 n2 |n1 n2')
    set('a', [row(3)])
    await later()
    expect(shown()).toBe('n3 |n1 n2')
    expect([names(state.a), names(state.b)]).toEqual(['n3', 'n1 n2'])

    // And back: one list at both again, which changes at both.
    set('a', state.b)
    set('b', 0, 'name', 'z')
    await later()
    expect(shown()).toBe('z n2 |z n2')
    set('b', [])
    await later()
    expect(shown()).toBe('z n2 |')
  })

  it('two lists that change places', async () => {
    const { state, set } = show<Two>(both, { a: [row(1), row(2)], b: [row(3)] })
    const change = () => set(produce<Two>((draft) => ([draft.a, draft.b] = [draft.b, draft.a])))
    change()
    await later()
    expect(shown()).toBe('n3 |n1 n2')
    set('a', 0, 'name', 'z')
    await later()
    expect(shown()).toBe('z |n1 n2')
    change()
    set('a', [...state.a, row(4)])
    await later()
    expect(shown()).toBe('n1 n2 n4 |z')
  })

  it('two lists that change places, as plain data', async () => {
    const { state, set } = show<Two>(both, { a: [row(1), row(2)], b: [row(3)] })
    set({ a: unwrap(state.b), b: unwrap(state.a) })
    await later()
    expect(shown()).toBe('n3 |n1 n2')
  })

  it('an effect runs once for a write, and not for one at another place', async () => {
    const seen: string[] = []
    const Log = (props: { items: Row[] }) => {
      createEffect(() => {
        seen.push(names(props.items))
      })

      return null
    }
    const { set } = show<Two>((state) => <Log items={state.a} />, { a: [row(1)], b: [row(3)] })
    set('b', [row(4)])
    set('a', [row(5), row(6)])
    await later()
    expect(seen).toEqual(['n1', 'n5 n6'])
  })
})

describe('what is held', () => {
  it('a list goes on with its place, a copy of it does not', () => {
    const [state, set] = createStore(start())
    const { items } = state
    const copy = [...items]
    set('items', [row(1)])
    expect([names(items), names(copy)]).toEqual(['n1', 'n8 n9'])

    set('items', copy)
    expect([names(items), names(state.items)]).toEqual(['n8 n9', 'n8 n9'])
    expect(state.items[0]).toBe(copy[0])
  })

  it('a row stays itself, whatever takes its place', () => {
    const [state, set] = createStore(start())
    const [first] = state.items as [Row]
    const { tags } = first
    set('items', [row(1), row(2)])
    expect([first.name, first.tags.join(), tags.join()]).toEqual(['n8', 't8', 't8'])
  })
})

describe('an object at two places', () => {
  interface Picked {
    items: Row[]
    picked: Row
  }
  const both = (state: Picked) => {
    const Name = (props: { row: Row }) => <b>{() => props.row.name}</b>

    return [<For each={state.items}>{(item) => <i>{item.name} </i>}</For>, '|', <Name row={state.picked} />]
  }
  const picked = (): Picked => {
    const items = [row(1), row(2)]

    return { items, picked: items[0] as Row }
  }

  it('has the same values at both, whichever is written', async () => {
    const { state, set } = show(both, picked())
    set('picked', 'name', 'y')
    await later()
    expect(shown()).toBe('y n2 |y')
    set('items', 0, 'name', 'z')
    await later()
    expect(shown()).toBe('z n2 |z')
    expect([state.picked.name, state.items[0]?.name]).toEqual(['z', 'z'])
  })

  it('stays in the list when another one is picked', async () => {
    const { state, set } = show(both, picked())
    const [first] = state.items as [Row]
    set({ picked: state.items[1] })
    await later()
    expect(shown()).toBe('n1 n2 |n2')
    expect(state.items[0]).toBe(first)

    set('picked', 'name', 'z')
    await later()
    expect(shown()).toBe('n1 z |z')
    expect(state.items.findIndex(({ id }) => id === state.picked.id)).toBe(1)
  })

  it('in itself, or in what is in it, is itself', () => {
    const next: { first?: object } = {}
    const first: { self?: object; next: object } = { next }
    first.self = first
    next.first = first
    const [state] = createStore<{ first: any }>({ first })
    expect(state.first.self).toBe(state.first)
    expect(state.first.next.first).toBe(state.first)
  })
})
