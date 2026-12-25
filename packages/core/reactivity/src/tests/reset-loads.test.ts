// @vitest-environment happy-dom
/**
 * Which sign-out a document starts over for, when it was asked for before, by
 * or after it, and that this ends. Whole documents that follow each other, in
 * one tab and in two, are in `e2e/sign-out.spec.ts`; here the clock is ours.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerReset, resetScope, setErrorHandler } from '../index'
import {
  _claimUserData,
  _followSignOuts,
  _holdsUntil,
  _isUsed,
  _loadAgain,
  _loadWhenBack,
  _resetBeforeStart,
  _resetState,
  _resetUser,
  type WithUsers,
} from '../internal'
import { _keepWhatFailed } from '../reset-tabs'

const STAMP = 'pyreon:reset'
const stamp = (): string | null => localStorage.getItem(STAMP)
/** Now, for `Date.now()` and `performance` alike. */
let clock = 0
let origin = 0
let ids = 0
/** The page loads that were asked for in this tab. */
let loads: ReturnType<typeof vi.spyOn>
let said: ReturnType<typeof vi.spyOn>
const listeners: (() => void)[] = []
const undo: (() => void)[] = []

/** The next document of this tab. Its answer took until now; `asked` is when the browser asked for it. */
function comes(asked: number): void {
  for (const off of listeners.splice(0)) off()
  Object.assign(_resetState(), { follows: undefined, stamp: undefined, startedOver: undefined, leaves: undefined, joins: undefined })
  _loadWhenBack(false)
  origin = asked
  _followSignOuts()
}

/** Loads the page as a visitor does, with nothing left of a sign-out. */
const opens = (): void => comes((clock += 1000))

/** Another tab signs its user out. The event reaches a page that runs. */
function elsewhere(isHeard = true): void {
  localStorage.setItem(STAMP, `${clock}.elsewhere${ids++}`)
  if (isHeard) window.dispatchEvent(new StorageEvent('storage', { key: STAMP, newValue: stamp() }))
}

const isHidden = (): boolean => document.documentElement.style.getPropertyValue('content-visibility') === 'hidden'

const does = (type: string, detail: number): void => {
  const event = new Event(type)
  Object.defineProperties(event, { isTrusted: { value: true }, detail: { value: detail } })
  window.dispatchEvent(event)
}

const clicks = (): void => does('click', 1)

/** `resetScope('user')` with a reset that fails. */
async function fails(): Promise<void> {
  const off = registerReset(() => {
    throw new Error('no backend')
  })
  await resetScope('user').catch(() => {})
  off()
}

beforeEach(() => {
  clock = 1_800_000_000_000
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '')
  loads = vi.spyOn(location, 'reload').mockImplementation(() => {})
  said = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
  vi.spyOn(performance, 'now').mockImplementation(() => clock - origin)
  Object.defineProperty(performance, 'timeOrigin', { configurable: true, get: () => origin })
  const listen = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
    listen(type, listener, true)
    listeners.push(() => window.removeEventListener(type, listener, true))
  })
  setErrorHandler(() => {})
  _keepWhatFailed('')
  opens()
})

afterEach(() => {
  delete (globalThis as { -readonly [key in keyof WithUsers]: WithUsers[key] }).__PYREON_USERS__
  for (const off of undo.splice(0)) off()
  for (const off of listeners.splice(0)) off()
  document.documentElement.removeAttribute('style')
  delete (performance as { timeOrigin?: number }).timeOrigin
  vi.restoreAllMocks()
})

describe('a document that a sign-out asked for', () => {
  it('does not start over for a sign-out of the document that it replaces, which still ran', async () => {
    await fails()
    const asked = clock
    clock += 20
    const first = stamp()
    await fails()
    expect(stamp()).not.toBe(first)
    clock += 20
    await resetScope('user')
    clock += 60
    comes(asked)
    expect(loads).toHaveBeenCalledOnce() // The second that failed did not ask for it once more, either.
  })

  it('starts over for one of another tab since then: its answer may show who was signed in there', async () => {
    await fails()
    const asked = clock
    clock += 20
    elsewhere(false)
    clock += 20
    // This page was cleared once more, and does not cover that up.
    const other = stamp()
    await resetScope('user')
    expect(stamp()).toBe(other)
    comes(asked)
    expect(loads).toHaveBeenCalledTimes(2)
  })

  it('is not asked for once more, but the page is hidden again, when it fails after one that worked', async () => {
    await fails()
    clock += 20
    await resetScope('user')
    expect(isHidden()).toBe(false)
    await fails()
    expect([loads.mock.calls.length, isHidden()]).toEqual([1, true])
  })

  it('is asked for once more when the page hears of a sign-out in another tab while it leaves', async () => {
    await fails()
    clock += 20
    elsewhere()
    expect(loads).toHaveBeenCalledTimes(2)
    comes(clock)
    expect(loads).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['its sign-out', () => resetScope('user')],
    ['its sign-out, which fails and asks for a page of its own,', fails],
  ])('is another one than the app asked for before %s: that one starts over', async (_what, signsOut) => {
    const asked = clock // `location.href = '/login'`
    clock += 20
    await signsOut()
    expect(stamp()).toBe(`${clock}${stamp()!.slice(13)}`)
    loads.mockClear()
    comes(asked)
    expect(loads).toHaveBeenCalledOnce()
    comes(clock)
    expect(loads).toHaveBeenCalledOnce()
  })

  it('starts over once where the clock of the browser process is behind, not for ever', async () => {
    await fails()
    clock += 20
    comes(clock - 5000)
    expect(loads).toHaveBeenCalledTimes(2)
    comes(clock - 5000)
    expect([loads.mock.calls.length, isHidden()]).toEqual([2, false])
  })

  it.each([
    ['the visitor chose to stay, half a minute ago', () => void (clock += 31_000)],
    ['somebody signed in on this one', _isUsed],
  ])('may never come (%s): a sign-out here is one like any other again', async (_why, then) => {
    await fails()
    clock += 20
    then()
    const [asked, first] = [clock, stamp()]
    clock += 20
    await resetScope('user')
    expect(stamp()).not.toBe(first)
    loads.mockClear()
    comes(asked)
    expect(loads).toHaveBeenCalledOnce()
  })

  it('stores nothing when it was asked for before a sign-out: it may show the user who left', () => {
    const asked = clock
    clock += 20
    elsewhere(false)
    comes(asked)
    expect(loads).toHaveBeenCalledOnce()
    expect(_claimUserData(localStorage, localStorage, ['key', 'draft'], () => {}, () => localStorage.setItem('draft', 'ada'))).toBe(false)
    expect(localStorage.getItem('draft')).toBeNull()
  })
})

describe('without a network', () => {
  it.each([
    ['another tab signs out', elsewhere],
    ['a reset fails', fails],
  ])('the page stays hidden when %s, and is loaded once there is one', async (_what, signsOut) => {
    opens()
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await signsOut()
    clicks()
    expect([loads.mock.calls.length, isHidden()]).toEqual([0, true])
    online.mockReturnValue(true)
    does('online', 0)
    expect([loads.mock.calls.length, isHidden()]).toEqual([1, true])
  })
})

describe('calls that overlap, as in a double click', () => {
  /** Whether a part of the page that a reset takes off is there. */
  let isThere = true

  /** One call for each entry of `signsOut`. Then the app's own resets of them are over, in the order of `ends`, and with them the calls. */
  async function overlap(ends: readonly (readonly [call: number, how: 'ends well' | 'fails'])[], signsOut: readonly (() => Promise<void>)[]): Promise<void> {
    const own: ((how: 'ends well' | 'fails') => void)[] = []
    undo.push(
      _holdsUntil(() => {
        isThere = false

        return () => void (isThere = true)
      }, 'page'),
      registerReset(() => new Promise((resolve, reject) => own.push((how) => (how === 'fails' ? reject(new Error('no backend')) : resolve())))),
    )
    const calls = signsOut.map((call) => call().catch(() => {}))
    await vi.waitFor(() => expect(own).toHaveLength(calls.length))
    for (const [call, how] of ends) {
      own[call]!(how)
      await calls[call]
    }
    undo.pop()!()
  }

  const app = (): Promise<void> => resetScope('user')
  /** A sign-out that does more before it loads the page, as the one of `@pyreon/auth`. */
  const held = (): Promise<void> => _resetUser().catch(() => _loadAgain())

  const stays = [
    ['the later one fails, then the earlier one ends well', [[1, 'fails'], [0, 'ends well']], [app, app]],
    ['the earlier one ends well, then the later one fails', [[0, 'ends well'], [1, 'fails']], [app, app]],
    ['the later one ends well, then the earlier one fails', [[1, 'ends well'], [0, 'fails']], [app, app]],
    ['a later one that loads the page itself fails, then the earlier one ends well', [[1, 'fails'], [0, 'ends well']], [app, held]],
    ['the third and the first fail, then the second ends well', [[2, 'fails'], [0, 'fails'], [1, 'ends well']], [app, app, app]],
  ] as const

  it.each(stays)('%s: the page stays away, and a click loads it', async (_what, ends, signsOut) => {
    await overlap(ends, signsOut)
    expect([loads.mock.calls.length, isHidden()]).toEqual([1, true])
    clicks()
    expect([loads.mock.calls.length, isHidden()]).toEqual([2, true])
  })

  it.each(stays)('%s, without a network: the page is loaded once there is one', async (_what, ends, signsOut) => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await overlap(ends, signsOut)
    expect([loads.mock.calls.length, isHidden()]).toEqual([0, true])
    online.mockReturnValue(true)
    does('online', 0)
    expect([loads.mock.calls.length, isHidden()]).toEqual([1, true])
  })

  it('the earlier one fails, then the later one ends well: that one has cleared everything, and shows the page', async () => {
    await overlap([[0, 'fails'], [1, 'ends well']], [app, app])
    loads.mockClear()
    clicks()
    does('online', 0)
    expect([loads.mock.calls.length, isHidden(), isThere]).toEqual([0, false, true])
  })

  it('a call after them that ends well shows the page', async () => {
    await overlap([[1, 'fails'], [0, 'ends well']], [app, app])
    expect([isHidden(), isThere]).toEqual([true, false])
    await resetScope('user')
    loads.mockClear()
    clicks()
    does('online', 0)
    expect([loads.mock.calls.length, isHidden(), isThere]).toEqual([0, false, true])
  })
})

describe('a page that signs out whenever it loads, because nobody is signed in', () => {
  it('tells the other tabs once: not again in the document that was loaded for that', async () => {
    elsewhere()
    comes(clock)
    const other = stamp()
    clock += 5000
    await resetScope('user')
    await fails()
    expect([stamp(), loads.mock.calls.length, isHidden()]).toEqual([other, 1, false])
  })

  it('nor in one that a sign-out in another tab takes away', async () => {
    elsewhere()
    const other = stamp()
    await resetScope('user')
    await fails()
    expect([stamp(), isHidden()]).toEqual([other, true])
  })

  it.each([
    ['somebody used it', clicks],
    ['somebody signed in on it', _isUsed],
    ['half a minute went by', () => void (clock += 31_000)],
  ])('but does once %s', async (_what, then) => {
    elsewhere()
    comes(clock)
    const other = stamp()
    then()
    await resetScope('user')
    expect(stamp()).not.toBe(other)
  })

  it('and when it was the server that signed somebody out', async () => {
    elsewhere()
    comes(clock)
    const other = stamp()
    await _resetBeforeStart()
    expect(stamp()).not.toBe(other)
  })
})

describe('sign-outs in other tabs, one after the other', () => {
  it('load the page twice in a row at most: then it is hidden and says why, and a click loads it', () => {
    for (const nth of [1, 2]) {
      elsewhere()
      expect(loads).toHaveBeenCalledTimes(nth)
      comes(clock)
      expect(isHidden()).toBe(false)
      clock += 1000
    }
    elsewhere()
    expect([loads.mock.calls.length, isHidden()]).toEqual([2, true])
    expect(said.mock.calls.flat()).toEqual([expect.stringMatching(/^\[Pyreon\] A sign-out loaded this page again twice in a row, .*Look for/)])
    clicks()
    expect(loads).toHaveBeenCalledTimes(3)
    comes(clock)
    elsewhere()
    expect(loads).toHaveBeenCalledTimes(4)
  })

  it('load it every time when they are far apart, also when nobody ever touches it', () => {
    for (const nth of [1, 2, 3, 4]) {
      clock += 60_000
      elsewhere()
      expect(loads).toHaveBeenCalledTimes(nth)
      comes(clock)
    }
    expect(said).not.toHaveBeenCalled()
  })

  it('leave the page of the third to the click also when a reset works there', async () => {
    for (let nth = 0; nth < 2; nth++) {
      elsewhere()
      comes(clock)
    }
    elsewhere()
    await resetScope('user')
    expect(isHidden()).toBe(true)
  })
})

/** Browsers keep what stands in the fields of a page for the document that takes its place. */
describe('the fields of a page that leaves', () => {
  let form: HTMLFormElement
  let before: ChildNode[]
  let fields: HTMLInputElement[]
  const sent = vi.fn((event: Event) => event.preventDefault())
  const inPage = (): Element[] => [...document.querySelectorAll('input,textarea,select')]

  beforeEach(() => {
    form = document.createElement('form')
    form.innerHTML = '<label>Name <input name="name" required></label><textarea name="note"></textarea><select name="size"><option>S<option>M</select><button>Save</button>'
    document.body.append(form)
    form.addEventListener('submit', sent)
    undo.push(() => form.remove())
    before = [...form.childNodes]
    fields = inPage() as HTMLInputElement[]
    for (const field of fields) field.value = field.name === 'size' ? 'M' : 'Ada'
    sent.mockClear()
  })

  const areBack = (): void => {
    expect([...form.childNodes]).toEqual(before)
    expect(inPage()).toEqual(fields)
    expect(fields.map((field) => field.value)).toEqual(['Ada', 'Ada', 'M'])
  }

  it.each([
    ['a click', clicks],
    ['a sign-in', _isUsed],
  ])('are out of it, also when a later reset shows it once more, until %s', async (_what, then) => {
    await fails()
    expect(inPage()).toEqual([])
    clicks() // The page is asked for once more.
    expect([loads.mock.calls.length, inPage()]).toEqual([2, []])
    clock += 20
    await resetScope('user')
    expect([isHidden(), inPage()]).toEqual([false, []])
    does('pointerdown', 0) // The page would move under the finger.
    expect(inPage()).toEqual([])
    then()
    areBack()
  })

  it.each([
    ['the visitor stayed, half a minute ago', () => void (clock += 31_000), () => resetScope('user')],
    ['the next test begins', () => {}, () => resetScope('test')],
  ])('come back with it when %s', async (_what, then, works) => {
    await fails()
    then()
    await works()
    expect(isHidden()).toBe(false)
    areBack()
  })

  it('do not come back while it is hidden, whoever signs in', async () => {
    await fails()
    _isUsed()
    expect([isHidden(), inPage()]).toEqual([true, []])
  })

  it('stay away when the app has removed them since, or where it has put them', async () => {
    await fails()
    const [name, note, size] = fields
    name!.remove()
    document.body.append(note!)
    undo.push(() => note!.remove())
    await resetScope('test')
    expect(inPage()).toEqual([size, note])
    expect(form.innerHTML).not.toContain('<!--')
  })

  it('are missing in a form that a script sends then: it is not sent', async () => {
    await fails()
    form.requestSubmit()
    clock += 20
    await resetScope('user')
    form.requestSubmit()
    expect(sent).not.toHaveBeenCalled()
    clicks()
    form.requestSubmit()
    expect(sent).toHaveBeenCalledOnce()
  })
})

describe("resetScope('test')", () => {
  it.each([
    ['a page that leaves', () => {}],
    ['a page that was just loaded', () => comes(clock)],
  ])('ends %s: the next test loads it like the first one', async (_what, then) => {
    await fails()
    then()
    await resetScope('test')
    await fails()
    expect(loads).toHaveBeenCalledTimes(2)
  })
})

describe('a sign-out that fails in a document loaded for one', () => {
  it('does not load it again', () => {
    _loadAgain()
    comes(clock)
    _loadAgain()
    expect(loads).toHaveBeenCalledOnce()
  })
})

describe('a build without users (`__PYREON_USERS__ === false`), where every sign-out loads the page', () => {
  it('loads it once for two sign-outs in one document: the next one starts over for neither', async () => {
    Object.assign(globalThis, { __PYREON_USERS__: false })
    const signsOut = (): Promise<string> => resetScope('user').then(() => 'it resolved', () => 'it rejected')
    expect(await signsOut()).toBe('it rejected')
    const [asked, first] = [clock, stamp()]
    clock += 20
    expect(await signsOut()).toBe('it rejected')
    expect(stamp()).toBe(first) // The other tabs have left for the first one.
    clock += 60
    comes(asked)
    expect([loads.mock.calls.length, isHidden()]).toEqual([1, false])
    // It signs out as it starts, because nobody is signed in, and goes on for whoever signs in now.
    expect(await signsOut()).toBe('it resolved')
    comes(clock)
    expect(loads).toHaveBeenCalledOnce()
    expect(_claimUserData(localStorage, localStorage, ['key', 'draft'], () => {}, () => localStorage.setItem('draft', 'bob'))).toBe(true)
  })
})
