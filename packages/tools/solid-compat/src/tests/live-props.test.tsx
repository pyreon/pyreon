/** @jsxImportSource @pyreon/solid-compat */
/** What a component makes at its first render follows the props of every later one (#5454). */
import type { VNodeChild } from '@pyreon/core'
import { settle } from '@pyreon/test-utils/render-counter'
import {
  type Accessor,
  children,
  createEffect,
  createMemo,
  createReaction,
  createResource,
  createSelector,
  createSignal,
  Index,
  mapArray,
  mergeProps,
  onMount,
  type ParentProps,
  render,
  splitProps,
} from '../index'

type Given = ParentProps<{ n: number; other?: string }>

let page: HTMLElement
let end = () => {}
let setN!: (n: number) => void
let setOther!: (other: string) => void
const html = () => page.innerHTML.replace(/<!--.*?-->/g, '')

/** Shows `Kid` with `n={1}`, below a component that can give it another one. */
async function show(Kid: (props: Given) => VNodeChild) {
  const Parent = () => {
    const [n, set] = createSignal(1)
    const [other, set2] = createSignal('a')
    setN = set
    setOther = set2

    return (
      <main>
        <Kid n={n()} other={other()}>
          <i>{String(n())}</i>
        </Kid>
      </main>
    )
  }
  page = document.createElement('div')
  end = render(() => <Parent />, page)
  await settle()
}

afterEach(() => end())

describe('after the parent gives another prop', () => {
  it.each<[string, (props: Given) => Accessor<unknown>, unknown, unknown]>([
    ['a memo', (props) => createMemo(() => props.n * 10), 10, 20],
    ['a memo of a memo', (props) => {
      const ten = createMemo(() => props.n * 10)

      return createMemo(() => ten() + 1)
    }, 11, 21],
    ['a resource', (props) => createResource(() => props.n, async (n) => n * 10)[0], 10, 20],
    ['a selector', (props) => {
      const is = createSelector(() => props.n)

      return () => `${is(1)} ${is(2)}`
    }, 'true false', 'false true'],
    ['splitProps()', (props) => {
      const [own] = splitProps(props, ['n'])

      return createMemo(() => own.n * 10)
    }, 10, 20],
    ['mergeProps()', (props) => {
      const all = mergeProps({ n: 7 }, props)

      return createMemo(() => all.n * 10)
    }, 10, 20],
    ['mapArray()', (props) => mapArray(() => [props.n], (n) => n * 10), [10], [20]],
    ['the names', (props) => createMemo(() => Object.keys(props).join()), 'n,other,children', 'n,other,children'],
  ])('%s follows it', async (_name, make, first, then) => {
    const seen: unknown[] = []
    await show((props) => {
      const value = make(props)
      seen.push(value())

      return <p />
    })
    expect(seen.at(-1)).toEqual(first)
    setN(2)
    await settle()
    expect(seen.at(-1)).toEqual(then)
  })

  it('children() and <Index> show it, and the child renders once', async () => {
    let renders = 0
    await show((props) => {
      renders++
      const content = children(() => props.children)

      return (
        <p>
          {content()}
          <Index each={[props.n]}>{(n) => <b>{String(n())}</b>}</Index>
        </p>
      )
    })
    expect([html(), renders]).toEqual(['<main><p><i>1</i><b>1</b></p></main>', 1])
    setN(2)
    await settle()
    expect([html(), renders]).toEqual(['<main><p><i>2</i><b>2</b></p></main>', 2])
  })

  it('only the effects that read it run again, also one that writes a signal', async () => {
    const log: string[] = []
    await show((props) => {
      const [copy, setCopy] = createSignal(0)
      createEffect(() => log.push(`n ${props.n}`))
      createEffect(() => log.push(`other ${props.other}`))
      createEffect(() => void setCopy(props.n))
      createReaction(() => log.push('changed'))(() => void props.n)
      onMount(() => void log.push('mount'))

      return <p>{String(copy())}</p>
    })
    expect(log).toEqual(['n 1', 'other a', 'mount'])
    log.length = 0
    setN(2)
    await settle()
    expect(html()).toBe('<main><p>2</p></main>')
    expect(log).toEqual(['n 2', 'changed'])
    log.length = 0
    setOther('b')
    await settle()
    expect(log).toEqual(['other b'])
  })
})

it('the props look like an object of their own', async () => {
  let seen!: Given
  await show((props) => {
    seen = props

    return null
  })
  expect(Object.keys(seen)).toEqual(['n', 'other', 'children'])
  expect(['n' in seen, 'x' in seen, Object.hasOwn(seen, 'n'), Object.hasOwn(seen, 'now')]).toEqual([true, false, true, false])
  expect({ ...seen, children: null }).toEqual({ n: 1, other: 'a', children: null })
  expect(Object.getPrototypeOf(seen)).toBe(Object.prototype)
  expect(seen.hasOwnProperty('other')).toBe(true)
})
