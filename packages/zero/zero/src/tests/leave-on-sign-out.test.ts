// @vitest-environment happy-dom
/**
 * A page that shows the user and could not load the code that follows a
 * sign-out in another tab: it leaves with the user all the same. Two such
 * tabs, with a real sign-out, are in `e2e/zero-islands-only.spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClientLazy } from '../client-lazy'
import { startIslandsOnlyPage } from '../client-marker'

vi.mock('../follow-sign-outs', () => {
  throw new Error('not loaded')
})

vi.mock('../client', () => ({ startClient: () => () => {} }))

// Not from `@pyreon/server`: that brings the code that does not load here, and it would answer the sign-out too.
const ISLANDS_ONLY_MARKER = '<meta name="pyreon-hydrate" content="islands">'
const KEY = 'pyreon:reset'
/** As a sign-out writes it, that long after this page was asked for. */
const stampAt = (ms: number) => `${Math.floor(performance.timeOrigin + ms)}.abcdefgh`
/** Longer than the page is open, so it is one that comes. */
const LATER = stampAt(3_600_000)

let error: ReturnType<typeof vi.spyOn>
let reload: ReturnType<typeof vi.spyOn>
let listeners: Parameters<typeof window.addEventListener>[] = []

beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
  reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
  listeners = []
  const add = window.addEventListener.bind(window) as (...args: unknown[]) => void
  vi.spyOn(window, 'addEventListener').mockImplementation((...args: unknown[]) => {
    listeners.push(args as (typeof listeners)[number])
    add(...args)
  })
})

afterEach(() => {
  for (const args of listeners) window.removeEventListener(args[0], args[1], args[2])
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '')
  document.documentElement.innerHTML = '<head></head><body></body>'
})

const show = (marker = ISLANDS_ONLY_MARKER) => {
  document.documentElement.innerHTML = `<head><title>Card of A</title>${marker}</head><body><main>of A</main><input value="A"></body>`
}

/** An islands-only page of A, once it listens. */
async function islandsPage(): Promise<void> {
  error.mockClear()
  show()
  startIslandsOnlyPage({})
  await vi.waitFor(() => expect(error).toHaveBeenCalled())
}

const changed = (key: string | null, newValue: string | null = null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue }))

function signOutElsewhere(stamp = LATER): void {
  localStorage.setItem(KEY, stamp)
  changed(KEY, stamp)
}

const shown = () => document.documentElement.textContent
const comeBack = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))

/** Nothing of the page is left, and it was asked for this often. */
function expectGone(times = 1): void {
  expect(document.documentElement.childNodes).toHaveLength(0)
  expect(document.title).toBe('')
  expect(reload).toHaveBeenCalledTimes(times)
}

describe('without the code that follows a sign-out', () => {
  it('an islands-only page is emptied and loaded again when another tab signs out', async () => {
    await islandsPage()
    expect(shown()).toContain('of A')
    expect(reload).not.toHaveBeenCalled()
    sessionStorage.setItem('draft', 'of A')
    signOutElsewhere()

    expectGone()
    expect(Object.keys(sessionStorage)).toEqual([KEY])
  })

  /** The page `startClientLazy` starts, whose routes do not load. */
  async function appPageGoes(routes: () => Promise<{ routes: [] }>): Promise<void> {
    show('')
    startClientLazy({ routes })
    await vi.waitFor(() => expect(listeners.map(([type]) => type)).toContain('storage'))
    expect(shown()).toContain('of A')
    signOutElsewhere()
    expectGone()
  }

  it('so is an app page that could not load its routes', () => appPageGoes(() => Promise.reject(new Error('not loaded'))))

  it('also when the app prevented the error, so that they are `undefined`', async () => {
    // The start still says that it had nothing to start.
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    await appPageGoes(() => Promise.resolve(undefined as never))
    await vi.waitFor(() => expect(unhandled).toHaveBeenCalledOnce())
    process.off('unhandledRejection', unhandled)
  })

  it('an app page that did load leaves it to the app', async () => {
    show('')
    const routes = vi.fn(async () => ({ routes: [] }))
    startClientLazy({ routes })
    await vi.waitFor(() => expect(routes).toHaveBeenCalled())
    await new Promise((done) => setTimeout(done, 20))
    expect(listeners).toEqual([])
  })

  it('the first note of a user, another key and an emptied storage are no sign-out', async () => {
    localStorage.setItem(KEY, stampAt(-1000))
    await islandsPage()
    changed('theme', 'dark')
    localStorage.clear()
    changed(null)
    signOutElsewhere('0'.repeat(22))
    comeBack()
    expect(shown()).toContain('of A')
    expect(reload).not.toHaveBeenCalled()
  })

  it('hears of the sign-out also when the storage was emptied right after it', async () => {
    await islandsPage()
    changed(KEY, LATER)
    expectGone()
  })

  it('looks when the browser shows the page again from its back/forward cache', async () => {
    await islandsPage()
    localStorage.setItem(KEY, LATER)
    comeBack()
    expectGone()
  })

  it('asks for the page once, however many keys the sign-out changes, and again when the visitor stayed', async () => {
    await islandsPage()
    signOutElsewhere()
    changed('cart')
    changed(null)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    expectGone(1)
    window.dispatchEvent(new Event('click'))
    expectGone(2)
    comeBack()
    expectGone(3)
  })

  it.each([
    ['refuses it with an error', () => { throw new DOMException('too many calls', 'SecurityError') }],
    ['refuses it in silence', () => {}],
  ])('is loaded again by its address when the browser does not write the history: it %s', async (_how, refuses) => {
    history.replaceState(null, '', '#part')
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => {})
    await islandsPage()
    const refused = vi.spyOn(history, 'replaceState').mockImplementation(refuses)
    signOutElsewhere()
    expectGone(0)
    window.dispatchEvent(new Event('click'))
    refused.mockRestore()
    history.replaceState(null, '', location.pathname)
    expect(replace.mock.calls).toEqual([[location.href], [location.href]])
  })

  it('a click asks for it also when the first time ended with an error', async () => {
    await islandsPage()
    reload.mockImplementationOnce(() => {
      throw new Error('not now')
    })
    const unheard = (event: Event) => event.preventDefault()
    window.addEventListener('error', unheard)
    try {
      signOutElsewhere()
    } catch {
      // happy-dom may hand it to who dispatched the event.
    }
    expectGone(1)
    window.dispatchEvent(new Event('click'))
    expectGone(2)
  })

  it('a double click, a held key and a modifier ask for it once', async () => {
    await islandsPage()
    signOutElsewhere()
    const asks = (type: string, init: object) => window.dispatchEvent(Object.assign(new Event(type), init))
    asks('click', { detail: 2 })
    asks('keydown', { key: 'Enter', repeat: true })
    for (const key of ['Meta', 'Control', 'Alt', 'AltGraph', 'Shift']) asks('keydown', { key })
    expectGone(1)
    asks('click', { detail: 1 })
    asks('keydown', { key: 'Enter' })
    expectGone(3)
  })

  it('stays empty without a network, and is loaded once there is one', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await islandsPage()
    signOutElsewhere()
    window.dispatchEvent(new Event('click'))
    expectGone(0)
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expectGone(1)
  })

  it('a field that is taken off the page saves nothing', async () => {
    await islandsPage()
    const save = vi.fn()
    const field = document.querySelector('input')!
    field.addEventListener('change', save)
    // As Chromium does, for the field that has the focus.
    const root = document.documentElement
    vi.spyOn(root, 'textContent', 'set').mockImplementation(() => {
      field.dispatchEvent(new Event('change', { bubbles: true }))
      root.replaceChildren()
    })
    signOutElsewhere()
    expectGone()
    expect(save).not.toHaveBeenCalled()
  })

  it('a build without users has none of it', async () => {
    vi.stubGlobal('__ZERO_USERS__', false)
    show()
    startIslandsOnlyPage({})
    show('')
    startClientLazy({ routes: () => Promise.reject(new Error('not loaded')) })
    await new Promise((done) => setTimeout(done, 20))
    expect(listeners).toEqual([])
  })
})

describe('a sign-out while the page was on its way', () => {
  it('is noticed as soon as it is clear that the code does not come', async () => {
    localStorage.setItem(KEY, LATER)
    await islandsPage()
    expectGone()
  })

  it('the page that is loaded for it stays, without that code too', async () => {
    await islandsPage()
    signOutElsewhere()
    const next = performance.timeOrigin + 60_000
    vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(next)
    await islandsPage()
    expect(shown()).toContain('of A')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a page that was asked for before it does not stay', async () => {
    localStorage.setItem(KEY, LATER)
    // The document before asked for the page a moment after this one was asked for.
    sessionStorage.setItem(KEY, `${LATER} ${performance.timeOrigin + 10}`)
    await islandsPage()
    expectGone()
  })

  it('where the clock of the page never gets past it, two loads are the end', async () => {
    localStorage.setItem(KEY, LATER)
    await islandsPage()
    expectGone(1)
    await islandsPage()
    expectGone(2)
    for (let load = 0; load < 3; load++) {
      await islandsPage()
      expect(shown()).toContain('of A')
    }
    expect(reload).toHaveBeenCalledTimes(2)
  })
})

// Last: from here on the code that follows a sign-out is in this file.
describe('together with that code', () => {
  it('the next document knows the sign-out it was loaded for', async () => {
    history.replaceState({ scroll: 3 }, '')
    await islandsPage()
    signOutElsewhere()
    expectGone()
    expect(history.state).toEqual({ scroll: 3, [KEY]: 1 })
    const next = performance.timeOrigin + 60_000
    vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(next)
    show()
    const { _followSignOuts, _resetState } = await import('@pyreon/reactivity/internal')
    _followSignOuts()
    expect(_resetState().follows).toBe(true)
    expect(_resetState().startedOver).toBeGreaterThan(0)
    expect(shown()).toContain('of A')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('leaves the sign-out to it once it is here, after all', async () => {
    const { _resetState } = await import('@pyreon/reactivity/internal')
    expect(_resetState().follows).toBe(true)
    await islandsPage()
    const content = document.body
    // Not of that code's, whose listeners went with the test before.
    signOutElsewhere()
    expect(content.isConnected).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })
})
