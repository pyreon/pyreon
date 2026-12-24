/**
 * What a component runs during a server render, measured against `react` and
 * `react-dom/server` 19.3.1: no effect and no imperative handle, no store
 * subscription, and a state set by the body is in the answer.
 */
import { later, serverRenderers } from '@pyreon/test-utils/server'
import {
  createContext,
  memo,
  use,
  useContext,
  useEffect,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from '../index'
import { getCurrentInstance } from '@pyreon/runtime-dom/compat'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { jsx } from '../jsx-runtime'
import { AskingPage, SENT } from './fixtures/asking-form'

const p = (children: string | number) => jsx('p', { children: String(children) })

describe.each(serverRenderers(jsx))('react-compat in %s', (_name, render) => {
  it('runs no effect and fills no imperative handle', async () => {
    const ran: string[] = []
    const handle = { current: null as number | null }
    const Page = () => {
      useInsertionEffect(() => void ran.push('insertion'))
      useLayoutEffect(() => void ran.push('layout'), [])
      useEffect(() => void ran.push('effect'), [])
      useImperativeHandle(handle, () => ran.push('handle'))

      return p('page')
    }

    expect(await render(Page)).toContain('<p>page</p>')
    await later()
    expect(ran).toEqual([])
    expect(handle.current).toBe(null)
  })

  it('sends the page that the Chromium test of use() takes over', async () => {
    expect(await render(() => jsx(AskingPage, { name: Promise.resolve('Ann') }))).toContain(SENT)
  })

  it('waits for what use() reads', async () => {
    const name = new Promise<string>((answer) => setTimeout(answer, 2, 'Ann'))
    const letter = new Promise<string>((answer) => setTimeout(answer, 5, 'B'))
    const Theme = createContext('light')
    const Name = () => {
      const [n] = useState(3)
      const both = `${use(name)} ${use(letter)}`

      return p(`${n} ${both} ${useContext(Theme)}`)
    }
    const Page = () => jsx(Theme.Provider, { value: 'dark', children: jsx('main', { children: [jsx(Name, {}), p('after')] }) })

    expect(await render(Page)).toContain('<main><!--$--><p>3 Ann B dark</p><!--/$--><p>after</p></main>')
  })

  it('reads an external store and never subscribes to it', async () => {
    const subscribe = vi.fn(() => () => {})
    const Page = () => {
      const both = useSyncExternalStore(
        subscribe,
        () => 'client',
        () => 'server',
      )
      const one = useSyncExternalStore(subscribe, () => 'client')
      const [own] = useState('own')

      return p(`${both} ${one} ${own}`)
    }

    expect(await render(Page)).toContain('<p>server client own</p>')
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('answers with the state the body set, and keeps refs and memos', async () => {
    let made = 0
    const Page = () => {
      const [count, setCount] = useState(0)
      const [twice, add] = useReducer((n: number, by: number) => n + by, 0)
      const ref = useRef<object | null>(null)
      if (!ref.current) ref.current = { made: ++made }
      const memoed = useMemo(() => ++made, [])
      if (count < 3) {
        setCount(count + 1)
        add(2)
      }

      return p(`${count} ${twice} ${memoed}`)
    }

    expect(await render(Page)).toContain('<p>3 6 2</p>')
    expect(made).toBe(2)
  })

  it('does the same in a memo component', async () => {
    const Page = memo(() => {
      const [count, setCount] = useState(0)
      if (count < 3) setCount(count + 1)

      return p(count)
    })

    expect(await render(() => jsx(Page, {}))).toContain('<p>3</p>')
  })

  it('releases a component that reads a context without a provider', async () => {
    const theme = createContext('light')
    const Page = () => {
      const value = useContext(theme)
      const [own] = useState('own')

      return p(`${value} ${own}`)
    }

    for (let i = 0; i < 300; i++) expect(await render(Page)).toContain('<p>light own</p>')
    expect(theme._frames.defaultValue.readers.size).toBe(0)
  })

  it('renders again 25 times at most, and then says so', async () => {
    const upTo = (max: number) => () => {
      const [count, setCount] = useState(0)
      if (count < max) setCount(count + 1)

      return p(count)
    }
    const report = spyOnErrors()

    expect(await render(upTo(25))).toContain('<p>25</p>')
    expect(report).not.toHaveBeenCalled()
    const failure = await render(upTo(26)).then(
      () => report.mock.calls.flat().join(' '),
      (error: Error) => error.message,
    )
    report.mockRestore()
    expect(failure).toContain('[Pyreon] Too many re-renders')
  })

  it('fails a render whose second run throws, and the next one is not affected', async () => {
    const report = spyOnErrors()
    const Fails = () => {
      const [count, setCount] = useState(0)
      if (count === 1) throw new Error('second run')
      setCount(1)

      return p(count)
    }
    await render(Fails).catch(() => {})

    expect(getCurrentInstance()).toBe(null)
    expect(report.mock.calls.flat().join(' ')).not.toContain('Hook count changed')
    report.mockRestore()
    expect(await render(() => p(useState('next')[0]))).toContain('<p>next</p>')
  })
})
