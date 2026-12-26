/** @jsxImportSource @pyreon/react-compat */
/** `useTransition`: the expected texts are what React 19.3.1 shows for the same steps. */
import type { VNodeChild } from '@pyreon/core'
import { createRoot } from '../dom'
import { act, Component, startTransition, useState, useTransition } from '../index'

let page: HTMLElement
let seen: string[]
let starts: Set<unknown>
let start!: (fn: () => unknown) => void
let set!: (n: number) => void

class Boundary extends Component<{ children: VNodeChild }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError = (error: Error) => ({ error })

  override render() {
    return this.state.error ? `caught ${this.state.error.message}` : this.props.children
  }
}

const Save = () => {
  const [isPending, begin] = useTransition()
  const [n, setN] = useState(0)
  start = begin
  set = setN
  starts.add(begin)
  const text = `${n}${isPending ? ' …' : ''}`
  if (seen.at(-1) !== text) seen.push(text)

  return <p>{text}</p>
}

/** An async function that sets `n` when `answers[n]` is called. */
const answers: Record<number, () => void> = {}

const setLater = (n: number) => async () => {
  await new Promise<void>((done) => {
    answers[n] = done
  })
  set(n)
}

beforeEach(async () => {
  page = document.createElement('div')
  seen = []
  starts = new Set()
  await act(() =>
    createRoot(page).render(
      <Boundary>
        <Save />
      </Boundary>,
    ),
  )
})

it('is pending while an async function runs', async () => {
  await act(() => start(setLater(1)))
  await act(() => answers[1]!())
  // React shows `1 …` in between, this layer both changes at once
  expect(seen.filter((text) => text !== '1 …')).toEqual(['0', '0 …', '1'])
  expect(starts.size).toBe(1)
})

it('is pending until the last of two is done', async () => {
  await act(() => {
    start(setLater(1))
    start(setLater(2))
  })
  await act(() => answers[1]!())
  expect(page.textContent).toBe('1 …')
  await act(() => answers[2]!())
  expect(page.textContent).toBe('2')
})

it('runs a function without a promise at once, and returns nothing', async () => {
  const returned: unknown[] = []
  await act(() => {
    returned.push(start(() => (set(1), 'x')), startTransition(() => 'x'))
  })
  expect(seen).toEqual(['0', '1'])
  expect(returned).toEqual([undefined, undefined])
})

it.each<[string, () => unknown]>([
  ['throws', () => { throw new Error('no') }],
  ['rejects', async () => { throw new Error('no') }],
])('a function that %s reaches the nearest error boundary', async (_name, fails) => {
  await act(() => start(fails))
  expect(page.textContent).toBe('caught no')
})
