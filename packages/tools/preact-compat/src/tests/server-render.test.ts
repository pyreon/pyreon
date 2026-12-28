/**
 * What a component runs during a server render, measured against `preact`
 * 11.3.0 and `preact-render-to-string` 6.8.4: no effect, no imperative handle,
 * no `componentDidMount`, and a state set by the body is in the answer.
 */
import { later, serverRenderers } from '@pyreon/test-utils/server'
import { memo, use, useImperativeHandle } from '../compat'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from '../hooks'
import { Component } from '../index'
import { getCurrentInstance } from '@pyreon/runtime-dom/compat'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { jsx } from '../jsx-runtime'
import { AskingPage, SENT } from './fixtures/asking-form'
import { useSignalEffect } from '../signals'

const p = (children: string | number) => jsx('p', { children: String(children) })

describe.each(serverRenderers(jsx))('preact-compat in %s', (_name, render) => {
  it('sends the page that the Chromium test of use() takes over', async () => {
    expect(await render(() => jsx(AskingPage, { name: Promise.resolve('Ann') }))).toContain(SENT)
  })

  it('waits for what use() reads', async () => {
    const name = new Promise<string>((answer) => setTimeout(answer, 2, 'Ann'))
    const Name = () => {
      const [n] = useState(3)

      return p(`${n} ${use(name)}`)
    }
    const Page = () => jsx('main', { children: [jsx(Name, {}), p('after')] })

    expect(await render(Page)).toContain('<main><!--$--><p>3 Ann</p><!--/$--><p>after</p></main>')
  })

  it('runs no effect and fills no imperative handle', async () => {
    const ran: string[] = []
    const handle = { current: null as number | null }
    const Page = () => {
      useLayoutEffect(() => void ran.push('layout'), [])
      useEffect(() => void ran.push('effect'), [])
      useSignalEffect(() => void ran.push('signal effect'))
      useImperativeHandle(handle, () => ran.push('handle'))

      return p('page')
    }

    expect(await render(Page)).toContain('<p>page</p>')
    await later()
    expect(ran).toEqual([])
    expect(handle.current).toBe(null)
  })

  it('does not mount a class component', async () => {
    const ran: string[] = []
    class Page extends Component {
      override componentDidMount() {
        ran.push('did mount')
      }

      override render() {
        return p('page')
      }
    }

    expect(await render(Page)).toContain('<p>page</p>')
    await later()
    expect(ran).toEqual([])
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

    expect(await render(Page)).toContain('<p>3</p>')
  })

  it('stops after 25 runs of a body that keeps setting state', async () => {
    let runs = 0
    const Page = () => {
      const [count, setCount] = useState(0)
      runs++
      setCount(count + 1)

      return p(count)
    }

    expect(await render(Page)).toContain('<p>24</p>')
    expect(runs).toBe(25)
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
    report.mockRestore()
    expect(await render(() => p(useState('next')[0]))).toContain('<p>next</p>')
  })
})
