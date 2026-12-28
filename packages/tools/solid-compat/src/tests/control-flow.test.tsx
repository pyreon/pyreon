/** @jsxImportSource @pyreon/solid-compat */
/**
 * `<For>`, `<Index>`, `<Show>`, `<Switch>` and `classList` as Solid code writes them
 * (#5451). The same steps on `solid-js` 1.9.21 give the same values. Two things
 * are ours: `by`, and the order of the class names after a change.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import {
  createEffect,
  createRenderEffect,
  createSignal,
  createStore,
  For,
  hydrate,
  Index,
  type JSX,
  Match,
  onCleanup,
  reconcile,
  render,
  Show,
  Switch,
} from '../index'

let page: HTMLElement
let remove = () => {}

const show = (code: () => JSX.Element) => {
  remove = render(code, page)
}

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))
const all = (tag: string) => [...page.querySelectorAll<HTMLElement>(tag)]
const texts = (tag = 'li') => all(tag).map((el) => el.textContent)
/** Which of `before` the elements are now: `toEqual` takes an equal one for the same. */
const placesOf = (before: Element[], tag = 'li') => all(tag).map((el) => before.indexOf(el))

beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  remove()
  page.remove()
  remove = () => {}
})

interface Named {
  name: string
}

const [ann, bob, cid] = ['ann', 'bob', 'cid'].map((name) => ({ name })) as [Named, Named, Named]

describe('<For>', () => {
  it('needs no `by`: an item keeps its element while it is in the list', async () => {
    const list = signal<Named[]>([ann, bob])
    show(() => <For each={() => list()}>{(item) => <li>{item.name}</li>}</For>)
    const before = all('li')
    list.set([cid, bob, ann])
    expect(texts()).toEqual(['cid', 'bob', 'ann'])
    expect(placesOf(before)).toEqual([-1, 1, 0])
    list.set([bob])
    expect(placesOf(before)).toEqual([1])
  })

  it('shows an item that is there twice in two rows', () => {
    const list = signal(['a', 'a', 'b'])
    show(() => <For each={() => list()}>{(item) => <li>{item}</li>}</For>)
    const [first] = all('li')
    list.set(['b', 'a', 'a', 'a'])
    expect(texts()).toEqual(['b', 'a', 'a', 'a'])
    expect(all('li')[1]).toBe(first)
  })

  it('a row that takes the index shows its place, also after a move', () => {
    const list = signal<Named[]>([ann, bob, cid])
    show(() => (
      <For each={() => list()}>
        {(item, index) => (
          <li>
            {index()} {item.name}
          </li>
        )}
      </For>
    ))
    expect(texts()).toEqual(['0 ann', '1 bob', '2 cid'])
    list.set([cid, ann, bob])
    expect(texts()).toEqual(['0 cid', '1 ann', '2 bob'])
    list.set([bob])
    expect(texts()).toEqual(['0 bob'])
  })

  it('with `by`, a new object with the same key keeps the row', () => {
    const list = signal([{ id: 'a', name: 'one' }, { id: 'b', name: 'two' }])
    show(() => (
      <For each={() => list()} by={(item) => item.id}>
        {(item) => <li>{item.name}</li>}
      </For>
    ))
    const before = all('li')
    list.set(list().map((item) => ({ ...item })).reverse())
    expect(placesOf(before)).toEqual([1, 0])
  })

  it('over a store makes only the row of a changed item again, also after `reconcile`', () => {
    const [state, setState] = createStore({
      items: [
        { id: 1, name: 'ann' },
        { id: 2, name: 'bob' },
        { id: 3, name: 'cid' },
      ],
    })
    show(() => <For each={() => state.items}>{(item) => <li>{item.name}</li>}</For>)
    let before = all('li')
    const step = (run: () => void) => {
      run()
      const places = placesOf(before)
      before = all('li')

      return [texts().join(' '), places]
    }

    expect(step(() => setState('items', 1, 'name', 'BOB'))).toEqual(['ann BOB cid', [0, -1, 2]])
    expect(step(() => setState('items', [...state.items, { id: 4, name: 'dan' }]))).toEqual(['ann BOB cid dan', [0, 1, 2, -1]])
    expect(step(() => setState('items', (items: { id: number }[]) => items.filter(({ id }) => id !== 1)))).toEqual(['BOB cid dan', [1, 2, 3]])
    const answer = [{ id: 4, name: 'dan' }, { id: 2, name: 'bea' }, { id: 3, name: 'cid' }]
    expect(step(() => setState('items', reconcile(answer)))).toEqual(['dan bea cid', [2, -1, 1]])
  })

  it('over a store with `by` keeps every row, and its item has the values of now', () => {
    const [state, setState] = createStore({ items: [{ id: 1, name: 'ann' }, { id: 2, name: 'bob' }] })
    show(() => (
      <For each={() => state.items} by={(item) => item.id}>
        {(item) => <li>{() => item.name}</li>}
      </For>
    ))
    const before = all('li')
    for (const name of ['BOB', 'bea']) {
      setState('items', 1, 'name', name)
      expect([texts(), placesOf(before)]).toEqual([['ann', name], [0, 1]])
    }
    setState('items', reconcile([{ id: 2, name: 'bix' }, { id: 1, name: 'ann' }]))
    expect([texts(), placesOf(before)]).toEqual([['bix', 'ann'], [1, 0]])
  })

  it.each([undefined, null, false, []] as const)('shows the fallback for %o, and the rows once there are any', (none) => {
    const list = signal<readonly string[] | undefined | null | false>(none)
    show(() => (
      <For each={() => list()} fallback={<p>nothing</p>}>
        {(item) => <li>{item}</li>}
      </For>
    ))
    expect([texts('p'), texts()]).toEqual([['nothing'], []])
    list.set(['a'])
    expect([texts('p'), texts()]).toEqual([[], ['a']])
    list.set([])
    expect([texts('p'), texts()]).toEqual([['nothing'], []])
  })

  it('takes what a component reads in its body, and any child as a row', async () => {
    let set!: (list: string[]) => void
    const App = () => {
      const [list, setList] = createSignal(['a', 'b'])
      set = setList

      return <For each={list()}>{(item, index) => (index() ? item : <b>{item}</b>)}</For>
    }
    show(() => <App />)
    expect(page.textContent).toBe('ab')
    set(['b', 'a', 'c'])
    await later()
    expect(page.textContent).toBe('bac')
    expect(texts('b')).toEqual(['b'])
  })

  it('ends what a row started when its item leaves', () => {
    const list = signal<Named[]>([ann, bob])
    const ended: string[] = []
    const Row = (props: Named) => {
      onCleanup(() => ended.push(props.name))

      return <li>{props.name}</li>
    }
    show(() => <For each={() => list()}>{(item) => <Row name={item.name} />}</For>)
    list.set([bob])
    expect(ended).toEqual(['ann'])
  })
})

describe('<Index>', () => {
  it('a place keeps its row, and only a row whose item changed is rendered again', () => {
    const list = signal(['a', 'b'])
    const log: string[] = []
    const Row = (props: Named) => {
      onCleanup(() => log.push(`end ${props.name}`))
      log.push(`make ${props.name}`)

      return <li>{props.name}</li>
    }
    show(() => <Index each={() => list()}>{(item, at) => <Row name={`${at}${item()}`} />}</Index>)
    const before = all('li')
    list.set(['a', 'c', 'd'])
    expect(texts()).toEqual(['0a', '1c', '2d'])
    expect(all('li')[0]).toBe(before[0])
    expect(log.sort()).toEqual(['end 1b', 'make 0a', 'make 1b', 'make 1c', 'make 2d'])
    log.length = 0
    list.set(['a'])
    expect(texts()).toEqual(['0a'])
    expect(log.sort()).toEqual(['end 1c', 'end 2d'])
  })

  it.each([undefined, null, false, []] as const)('shows the fallback for %o, and the rows once there are any', (none) => {
    const list = signal<readonly string[] | undefined | null | false>(none)
    show(() => (
      <Index each={() => list()} fallback={<p>nothing</p>}>
        {(item) => <li>{item()}</li>}
      </Index>
    ))
    expect([texts('p'), texts()]).toEqual([['nothing'], []])
    list.set(['a'])
    expect([texts('p'), texts()]).toEqual([[], ['a']])
    list.set([])
    expect([texts('p'), texts()]).toEqual([['nothing'], []])
  })

  it('takes what a component reads in its body, and any child as a row', async () => {
    let set!: (list: string[]) => void
    const App = () => {
      const [list, setList] = createSignal(['a', 'b'])
      set = setList

      return <Index each={list()}>{(item, at) => (at ? item() : <b>{item()}</b>)}</Index>
    }
    show(() => <App />)
    expect(page.textContent).toBe('ab')
    set(['b', 'a', 'c'])
    await later()
    expect(page.textContent).toBe('bac')
    expect(texts('b')).toEqual(['b'])
  })
})

describe('<Show>', () => {
  it('gives a function child the value, as a function', () => {
    const user = signal<Named | undefined>(undefined)
    show(() => (
      <Show when={() => user()} fallback={<i>none</i>}>
        {(it) => <p>{it().name}</p>}
      </Show>
    ))
    expect([texts('p'), texts('i')]).toEqual([[], ['none']])
    user.set(ann)
    expect([texts('p'), texts('i')]).toEqual([['ann'], []])
    user.set(bob)
    expect(texts('p')).toEqual(['bob'])
    user.set(undefined)
    expect([texts('p'), texts('i')]).toEqual([[], ['none']])
  })

  it('with `keyed`, the value itself', () => {
    const user = signal<Named | null>(ann)
    show(() => (
      <Show when={() => user()} keyed>
        {(it) => <p>{it.name}</p>}
      </Show>
    ))
    expect(texts('p')).toEqual(['ann'])
    user.set(bob)
    expect(texts('p')).toEqual(['bob'])
    user.set(null)
    expect(texts('p')).toEqual([])
  })

  it('takes what a component reads in its body', async () => {
    let set!: (user: Named) => void
    const App = () => {
      const [user, setUser] = createSignal<Named | undefined>(undefined)
      set = setUser

      return <Show when={user()}>{(it) => <p>{it().name}</p>}</Show>
    }
    show(() => <App />)
    expect(texts('p')).toEqual([])
    for (const user of [ann, bob]) {
      set(user)
      await later()
      expect(texts('p')).toEqual([user.name])
    }
  })

  it('keeps its elements while the value stays a value', () => {
    const count = signal(1)
    show(() => (
      <Show when={() => count()}>
        <p>some</p>
      </Show>
    ))
    const before = all('p')
    count.set(2)
    expect(placesOf(before, 'p')).toEqual([0])
    count.set(0)
    expect(all('p')).toEqual([])
  })

  it('a function without a parameter is a live child, and is called without the value', () => {
    const count = signal(1)
    const given: unknown[] = []
    show(() => (
      <Show when={true}>
        {(...args: unknown[]) => {
          given.push(...args)

          return <p>{count()}</p>
        }}
      </Show>
    ))
    count.set(2)
    expect([texts('p'), given]).toEqual([['2'], []])
  })

  it('a live text inside never reads the value after it went', () => {
    const user = signal<Named | undefined>(ann)
    show(() => <Show when={() => user()}>{(it) => <p>{() => it().name}</p>}</Show>)
    const error = spyOnErrors()
    const before = all('p')
    user.set(bob)
    expect(texts('p')).toEqual(['bob'])
    expect(placesOf(before, 'p')).toEqual([0])
    user.set(undefined)
    expect(texts('p')).toEqual([])
    expect(error).not.toHaveBeenCalled()
  })

  it.each([
    ['createEffect', createEffect],
    ['createRenderEffect', createRenderEffect],
  ])('%s inside never reads the value after it went', (_name, follow) => {
    const user = signal<Named | undefined>(ann)
    const error = spyOnErrors()
    const seen = new Set<string>()
    show(() => (
      <Show when={() => user()}>
        {(it) => {
          follow(() => void seen.add(it().name))

          return <p>here</p>
        }}
      </Show>
    ))
    user.set(bob)
    user.set(undefined)
    expect([...seen, ...texts('p')]).toEqual(['ann', 'bob'])
    expect(error).not.toHaveBeenCalled()
  })
})

describe('<Switch>', () => {
  it('shows the first <Match> with a value, and gives it to a function child', () => {
    const user = signal<Named | undefined>(undefined)
    const busy = signal(false)
    show(() => (
      <Switch fallback={<i>none</i>}>
        <Match when={() => busy()}>
          <p>busy</p>
        </Match>
        <Match when={() => user()}>{(it) => <p>{it().name}</p>}</Match>
        <Match when={() => user()} keyed>
          {(it) => <p>never {it.name}</p>}
        </Match>
      </Switch>
    ))
    expect([texts('p'), texts('i')]).toEqual([[], ['none']])
    user.set(ann)
    expect([texts('p'), texts('i')]).toEqual([['ann'], []])
    busy.set(true)
    expect(texts('p')).toEqual(['busy'])
    busy.set(false)
    user.set(bob)
    expect(texts('p')).toEqual(['bob'])
  })

  it.each<[string, () => JSX.Element]>([
    [
      'JSX',
      () => (
        <Match when={true}>
          <b>one</b>
          <b>two</b>
        </Match>
      ),
    ],
    ['h()', () => h(Match, { when: true }, h('b', null, 'one'), h('b', null, 'two'))],
  ])('shows all children of a <Match> made with %s', (_how, match) => {
    show(() => <Switch>{match()}</Switch>)
    expect(texts('b')).toEqual(['one', 'two'])
  })

  it('finds a <Match> in a list, and passes over what is none', () => {
    show(() => (
      <Switch fallback="none">
        {false}
        text
        <i>not a branch</i>
        {[[h(Match, { when: true }, ((it: () => boolean) => <b>{String(it())}</b>) as never)]]}
      </Switch>
    ))
    expect(page.textContent).toBe('true')
  })
})

describe('classList', () => {
  it('adds its names to `class`, and follows', async () => {
    let set!: (on: boolean) => void
    const App = () => {
      const [on, setOn] = createSignal(true)
      set = setOn

      return (
        <>
          <p class="a" classList={{ on: on(), off: !on(), 'b c': true, never: undefined }} />
          <p classList={{ on: on() }} />
          <p class={() => (on() ? 'x' : 'y')} classList={() => ({ on: on() })} />
        </>
      )
    }
    const classes = () => all('p').map((p) => p.className)
    show(() => <App />)
    expect(classes()).toEqual(['a on b c', 'on', 'x on'])
    set(false)
    await later()
    expect(classes()).toEqual(['a off b c', '', 'y'])
  })
})

describe('classList and class as functions', () => {
  it('follow a signal that is not of the component', () => {
    const on = signal(true)
    const Page = () => (
      <>
        <p class={() => (on() ? 'x' : 'y')} classList={{ a: true }} />
        <p class="a" classList={() => ({ on: on() })} />
      </>
    )
    show(() => <Page />)
    const before = all('p')
    on.set(false)
    expect(placesOf(before, 'p')).toEqual([0, 1])
    expect(all('p').map((p) => p.className)).toEqual(['y a', 'a'])
  })
})

describe('on a server', () => {
  const Page = () => (
    <main class="m" classList={{ on: true }}>
      <For each={[ann, bob]} fallback="no one">
        {(item, index) => (
          <li>
            {index()} {item.name}
          </li>
        )}
      </For>
      <For each={['x', 'x']}>{(item) => <li>{item}</li>}</For>
      <For each={[]} fallback={<i>empty</i>}>
        {() => null}
      </For>
      <Index each={['y', 'z']}>{(item, at) => <li>{`${at}${item()}`}</li>}</Index>
      <Index each={[]} fallback={<i>no place</i>}>
        {() => null}
      </Index>
      <Show when={ann}>{(it) => <p>{it().name}</p>}</Show>
      <Switch>
        <Match when={bob}>{(it) => <p>{it().name}</p>}</Match>
      </Switch>
    </main>
  )

  it('renders the same, and the browser takes it over', async () => {
    const warn = vi.spyOn(console, 'warn')
    const html = await renderToString(<Page />)
    expect(await new Response(renderToStream(<Page />)).text()).toBe(html)
    page.innerHTML = html
    const nodes = all('*')
    const state = () => [all('main')[0]?.className, texts(), texts('i'), texts('p')]
    const expected = ['m on', ['0 ann', '1 bob', 'x', 'x', '0y', '1z'], ['empty', 'no place'], ['ann', 'bob']]
    expect(state()).toEqual(expected)
    remove = hydrate(() => <Page />, page)
    expect(state()).toEqual(expected)
    expect(placesOf(nodes, '*')).toEqual(nodes.map((_, i) => i))
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('types', () => {
  it('a child function gets the type of the value, without what is no value', () => {
    const user = (): Named | undefined => ann
    expect(<Show when={user()}>{(it) => it().name.length}</Show>).toBeTruthy()
    expect(<Show when={user}>{(it) => it().name.length}</Show>).toBeTruthy()
    // @ts-expect-error — with `keyed` it is the value, not a function
    expect(<Show when={user()} keyed>{(it) => it().name}</Show>).toBeTruthy()
    // @ts-expect-error — `Named` has no `age`
    expect(<For each={[ann]}>{(item) => item.age}</For>).toBeTruthy()
    // @ts-expect-error — the index is a function
    expect(<For each={[ann]}>{(_item, index) => index + 1}</For>).toBeTruthy()
    expect(<Index each={[ann]}>{(item, at) => `${at + 1} ${item().name}`}</Index>).toBeTruthy()
    // @ts-expect-error — in `<Index>` the item is a function
    expect(<Index each={['ann']}>{(item) => item.trim()}</Index>).toBeTruthy()
    // @ts-expect-error — `on` is not a boolean
    expect(<p classList={{ on: 'yes' }} />).toBeTruthy()
  })
})
