/**
 * `useErrorBoundary()`, as in Preact 11.3.0: the component is the boundary of
 * what it renders and gets `[error, resetError]` (#5436). Every case ran
 * against Preact too.
 */
import { h, nativeCompat, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _b, _markFlowControl } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { useEffect, useErrorBoundary, useLayoutEffect, useState } from '../hooks'
import { jsx } from '../jsx-runtime'

type Body = () => VNodeChild

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

const broken = (message = 'boom') => () => {
  throw new Error(message)
}

/** Shows `child`, or the message of the error that came from it. */
const zone = (child: Body, onError?: (error: Error) => void) => () => {
  const [error] = useErrorBoundary(onError)

  return error ? jsx('b', { children: error.message }) : jsx('div', { children: jsx(child, {}) })
}

const open: (() => void)[] = []

function mounted(body: Body) {
  const host = document.createElement('div')
  const remove = mount(jsx(body, {}), host)
  open.push(remove)

  return { remove, html: async () => (await later(), host.innerHTML.replace(/<!--.*?-->/g, '')) }
}

describe('useErrorBoundary', () => {
  let logged: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    logged = spyOnErrors()
  })
  afterEach(() => {
    for (const remove of open.splice(0)) remove()
    logged.mockRestore()
  })

  it('gives no error and a function while nothing fails', async () => {
    let result: unknown[] = []
    const page = mounted(() => {
      result = useErrorBoundary()

      return jsx('p', { children: 'ok' })
    })

    expect(await page.html()).toBe('<p>ok</p>')
    expect(result).toEqual([undefined, expect.any(Function)])
  })

  it('shows an error of a child, after one call of the callback', async () => {
    const onError = vi.fn()

    expect(await mounted(zone(broken(), onError)).html()).toBe('<b>boom</b>')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(new Error('boom'), {})
  })

  it('shows an error of an update in a component of Pyreon, on a page without an <ErrorBoundary>', async () => {
    // As on a page just loaded: no boundary of an earlier test has asked for it.
    _b.x = null
    const bad = signal(false)
    const Native = nativeCompat(() => h('i', null, () => (bad() ? broken()() : 'fine')))
    const page = mounted(zone(Native))
    expect(await page.html()).toBe('<div><i>fine</i></div>')
    bad.set(true)
    expect(await page.html()).toBe('<b>boom</b>')
  })

  it('takes an error message that the callback puts into state', async () => {
    const page = mounted(() => {
      const [message, setMessage] = useState('')
      useErrorBoundary((error) => setMessage(String(error)))

      return message ? jsx('p', { children: message }) : jsx(broken(), {})
    })

    expect(await page.html()).toBe('<p>Error: boom</p>')
  })

  it.each<[string, (fail: () => void) => void]>([
    ['an effect', (fail) => useEffect(fail, [])],
    ['a layout effect', (fail) => useLayoutEffect(fail, [])],
  ])('takes an error of %s', async (_name, use) => {
    const child = () => {
      use(broken())

      return jsx('i', { children: 'child' })
    }

    expect(await mounted(zone(child)).html()).toBe('<b>boom</b>')
  })

  it('takes an error of a later render', async () => {
    let fail = () => {}
    const child = () => {
      const [late, setLate] = useState(false)
      fail = () => setLate(true)
      if (late) throw new Error('late')

      return jsx('i', { children: 'child' })
    }
    const page = mounted(zone(child))

    expect(await page.html()).toBe('<div><i>child</i></div>')
    fail()
    expect(await page.html()).toBe('<b>late</b>')
  })

  it('takes an error of a cleanup, and the other cleanups still run', async () => {
    const cleaned = vi.fn()
    let close = () => {}
    const child = () => {
      useEffect(() => broken('cleanup'), [])
      useEffect(() => cleaned, [])

      return jsx('i', { children: 'child' })
    }
    const page = mounted(
      zone(() => {
        const [on, setOn] = useState(true)
        close = () => setOn(false)

        return on ? jsx(child, {}) : 'closed'
      }),
    )
    await later()
    close()

    expect(await page.html()).toBe('<b>cleanup</b>')
    expect(cleaned).toHaveBeenCalledTimes(1)
  })

  it('resetError() renders the child again', async () => {
    const onError = vi.fn()
    let bad = true
    let reset = () => {}
    const page = mounted(() => {
      const [error, resetError] = useErrorBoundary(onError)
      reset = resetError

      return error ? jsx('b', { children: error.message }) : jsx(() => (bad ? broken()() : 'fine'), {})
    })

    expect(await page.html()).toBe('<b>boom</b>')
    reset()
    expect(await page.html()).toBe('<b>boom</b>')
    bad = false
    reset()
    expect(await page.html()).toBe('fine')
    expect(onError).toHaveBeenCalledTimes(2)
  })

  it('keeps its own state and shows the last of two errors', async () => {
    const onError = vi.fn()
    let add = () => {}
    const page = mounted(() => {
      const [n, setN] = useState(0)
      add = () => setN(n + 1)
      const [error] = useErrorBoundary(onError)
      const children = error ? error.message : [jsx(broken('one'), {}), jsx(broken('two'), {})]

      return jsx('div', { children: [n, ' ', children] })
    })

    expect(await page.html()).toBe('<div>0 two</div>')
    add()
    expect(await page.html()).toBe('<div>1 two</div>')
    expect(onError).toHaveBeenCalledTimes(2)
  })

  describe('leaves to the boundary above it', () => {
    it.each<[string, Body, string]>([
      ['an error of the component itself', () => (useErrorBoundary(), broken('own')()), 'own'],
      ['an error of what it shows for an error', zoneThatFailsAgain, 'again'],
      ['an error of the callback', zone(broken(), broken('callback')), 'callback'],
    ])('%s', async (_name, inner, message) => {
      expect(await mounted(zone(inner)).html()).toBe(`<b>${message}</b>`)
    })

    it('nothing that it can show itself', async () => {
      const onError = vi.fn()

      expect(await mounted(zone(zone(broken()), onError)).html()).toBe('<div><b>boom</b></div>')
      expect(onError).not.toHaveBeenCalled()
    })
  })

  it("does not take the router's notFound(), which is not an error", async () => {
    const onError = vi.fn()
    // The mark that `notFound()` of `@pyreon/router` puts on what it throws.
    const missing = new Error('missing')
    _markFlowControl(missing)
    const child = () => {
      throw missing
    }
    try {
      await mounted(zone(child, onError)).html()
    } catch {
      // Without a router nothing takes it.
    }

    expect(onError).not.toHaveBeenCalled()
  })

  it('a render that threw leaves no component behind for the next hook', async () => {
    await mounted(zone(broken())).html()

    expect(() => useState(0)).toThrow('Hook called outside of a component render')
  })
})

function zoneThatFailsAgain(): VNodeChild {
  const [error] = useErrorBoundary()

  return jsx(broken(error ? 'again' : 'first'), {})
}
