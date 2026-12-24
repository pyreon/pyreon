/**
 * @vitest-environment happy-dom
 *
 * `notFound()` and `redirect()` are answers of a page and no errors: the handlers of
 * `registerErrorHandler` never hear of one, wherever it was thrown. One that nothing takes
 * is printed; one that a `<NotFoundBoundary>` shows is not.
 */
import { type ComponentFn, Defer, type ErrorContext, h, onMount, onUnmount, registerErrorHandler, type VNode, type VNodeChild } from '@pyreon/core'
import { effect, setErrorHandler } from '@pyreon/reactivity'
import { NotFoundBoundary, notFound, redirect } from '@pyreon/router'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const printed: string[] = []
const open: (() => void)[] = []

beforeEach(() => {
  setErrorHandler(undefined as never)
  // Where an error in an effect goes when nobody takes it: here it would end the test run.
  vi.stubGlobal('reportError', () => {})
  vi.spyOn(console, 'error').mockImplementation((...line: unknown[]) => void printed.push(line.map(String).join(' ')))
})

afterEach(() => {
  for (const close of open.splice(0)) close()
  printed.length = 0
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Places of a component that can throw. `isTaken`: a boundary above gets it. */
const PLACES: [place: string, isTaken: boolean, make: (run: () => never) => () => VNodeChild | Promise<VNodeChild>][] = [
  ['the setup', true, (run) => () => run()],
  ['the setup of an async component', true, (run) => async () => run()],
  ['an async component, after its await', true, (run) => async () => {
    await Promise.resolve()

    return run()
  }],
  ['what an async component shows', true, (run) => async () => h('p', null, h(() => run(), null))],
  ['a text', true, (run) => () => h('p', null, () => run())],
  ['the load of a <Defer>', true, (run) => () => h(Defer as ComponentFn, { when: () => true, chunk: async () => run() })],
  ['onMount', false, (run) => () => {
    onMount(() => run())

    return 'page'
  }],
  ['onUnmount', false, (run) => () => {
    onUnmount(() => run())

    return 'page'
  }],
  ['an effect', false, (run) => () => {
    effect(() => run())

    return 'page'
  }],
]

type Page = (run: () => never) => VNodeChild

const STARTS: [string, (page: Page, run: () => never, host: HTMLElement) => Promise<() => void>][] = [
  ['mount', async (page, run, host) => mount(page(run), host)],
  ['hydrateRoot', async (page, run, host) => {
    // The server has it, and only the browser throws.
    host.innerHTML = await renderToString(page(() => 'fine' as never) as VNode)

    return hydrateRoot(host, page(run))
  }],
]

const CALLS: [string, () => never][] = [
  ['notFound()', () => notFound()],
  ['redirect()', () => redirect('/login')],
]

describe.each(STARTS)('registerErrorHandler, %s', (_start, start) => {
  const heard: unknown[] = []
  beforeEach(() => {
    heard.length = 0
    open.push(registerErrorHandler((ctx: ErrorContext) => void heard.push(ctx.error)))
  })

  /** What the page shows once everything has answered. Then it goes. */
  const visit = async (page: Page, run: () => never): Promise<string> => {
    const host = document.createElement('div')
    const stop = await start(page, run, host)
    await new Promise((done) => setTimeout(done))
    const shown = host.querySelector('b')?.textContent ?? ''
    stop()

    return shown
  }

  describe.each(PLACES)('%s', (_place, isTaken, make) => {
    const bare: Page = (run) => h(make(run) as ComponentFn, null)

    it.each(CALLS)('%s that nothing takes is printed and not reported', async (_call, run) => {
      expect(await visit(bare, run)).toBe('')
      expect(heard).toEqual([])
      expect(printed).toHaveLength(1)
    })

    it('a notFound() below a <NotFoundBoundary> is the page, and not reported', async () => {
      const page: Page = (run) => h(NotFoundBoundary, { fallback: h('b', null, 'none') }, bare(run))
      expect(await visit(page, () => notFound())).toBe(isTaken ? 'none' : '')
      expect(heard).toEqual([])
      expect(printed).toHaveLength(isTaken ? 0 : 1)
    })

    it('an error is reported once', async () => {
      const error = new Error('x')
      const fail = (): never => {
        throw error
      }
      await visit(bare, fail)
      expect(heard).toEqual([error])
    })
  })
})
