/** @jsxImportSource @pyreon/react-compat */
/** `useActionState`: the expected texts are what React 19.3.1 shows for the same steps. */
import type { VNodeChild } from '@pyreon/core'
import { createRoot, useFormState } from '../dom'
import { act, Component, useActionState } from '../index'

type Action = (state: string, payload: string) => string | PromiseLike<string>

let page: HTMLElement
let seen: string[]
let dispatches: Set<unknown>
let dispatch!: (payload: string) => void

class Boundary extends Component<{ children: VNodeChild }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError = (error: Error) => ({ error })

  override render() {
    return this.state.error ? `caught ${this.state.error.message}` : this.props.children
  }
}

/** Shows the state of `action` and notes each text it shows. */
async function show(action: Action): Promise<void> {
  const Form = () => {
    const [state, go, isPending] = useActionState(action, 'a')
    dispatch = go
    dispatches.add(go)
    const text = `${state}${isPending ? ' …' : ''}`
    if (seen.at(-1) !== text) seen.push(text)

    return <p>{text}</p>
  }
  await act(() =>
    createRoot(page).render(
      <Boundary>
        <Form />
      </Boundary>,
    ),
  )
}

/** Ends the action that runs. */
let answer!: () => void

/** An action that waits for {@link answer}. `x` fails. */
const add: Action = async (state, payload) => {
  seen.push(`run ${state}+${payload}`)
  await new Promise<void>((done) => {
    answer = done
  })
  if (payload === 'x') throw new Error('no')

  return state + payload
}

/** Calls dispatch for each letter in one handler, then ends `runs` actions. */
async function submit(letters: string, runs: number): Promise<void> {
  await act(() => {
    for (const letter of letters) dispatch(letter)
  })
  for (let i = 0; i < runs; i++) await act(() => answer())
}

beforeEach(() => {
  page = document.createElement('div')
  seen = []
  dispatches = new Set()
})

it('two calls in one handler run one after the other, and the second gets the state of the first', async () => {
  await show(add)
  await submit('bc', 2)
  expect(seen).toEqual(['a', 'run a+b', 'a …', 'run ab+c', 'abc'])
  expect(dispatches.size).toBe(1)
})

it('a call while another one runs waits for it', async () => {
  await show(add)
  await submit('b', 0)
  await submit('c', 2)
  expect(page.textContent).toBe('abc')
})

it('an action without a promise', async () => {
  await show((state, payload) => state + payload)
  await act(() => {
    dispatch('b')
    dispatch('c')
  })
  expect(seen).toEqual(['a', 'abc'])
})

it('a failed action drops the calls behind it, and its error reaches the boundary', async () => {
  await show(add)
  await submit('bxd', 2)
  expect(seen).toEqual(['a', 'run a+b', 'a …', 'run ab+x'])
  expect(page.textContent).toBe('caught no')
})

it('so does an action that throws', async () => {
  await show(() => {
    throw new Error('at once')
  })
  await act(() => dispatch('b'))
  expect(page.textContent).toBe('caught at once')
})

it('useFormState of react-dom is the same hook', () => {
  expect(useFormState).toBe(useActionState)
})
