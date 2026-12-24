/**
 * Real-Chromium regression lock for the Toaster RENDER layer.
 *
 * The store (`toast.ts`) is exhaustively unit-tested in node, but `toaster.tsx`
 * was coverage-excluded with ZERO browser test — which hid a severe bug: the
 * `<For by={id}>` rows read `message`/`type`/`state` STATICALLY off the snapshot
 * the For callback receives (W22), so `toast.update`, `toast.promise`
 * transitions, AND the `entering→visible` promotion never reflected in the DOM
 * (toasts were stuck `--entering` = opacity:0 = invisible). Each test here
 * mutates the store AFTER mount and asserts the LIVE DOM changes — the exact
 * thing the static-read code could not do.
 *
 * Bisect-verified: reverting `toaster.tsx`/`toast.ts` to the snapshot-read form
 * fails A/B/C/D (entering class never removed; update/promise text never
 * changes). See the PR description.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { query, queryOptional } from '@pyreon/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { _reset, toast } from '../toast'
import { Toaster } from '../toaster'

const nextFrame = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()))
  })

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
// The leave animation lingers for LEAVE_DURATION (200ms in the store); wait a
// touch longer so the hard removal has fired.
const LEAVE_WAIT = 260

let container: HTMLDivElement
let dispose: () => void

beforeEach(() => {
  _reset()
  container = document.createElement('div')
  document.body.appendChild(container)
  dispose = mount(h(Toaster, {}), container)
})

afterEach(() => {
  dispose()
  container.remove()
  document.body.innerHTML = ''
  _reset()
})

const msgEl = () => document.querySelector('.pyreon-toast__message')
const toastEl = () => queryOptional(document, '.pyreon-toast')

describe('the CSS variables', () => {
  it('a toast follows the shared ones, and its own ones win', async () => {
    toast('Saved!', { duration: 0 })
    await nextFrame()
    const colors = (): string[] => [getComputedStyle(toastEl()!).backgroundColor, getComputedStyle(toastEl()!).color]
    expect(colors()).toEqual(['rgb(255, 255, 255)', 'rgb(26, 26, 26)'])
    toastEl()!.parentElement!.setAttribute('style', '--pyreon-bg: rgb(1, 2, 3); --pyreon-fg: rgb(4, 5, 6)')
    expect(colors()).toEqual(['rgb(1, 2, 3)', 'rgb(4, 5, 6)'])
    toastEl()!.parentElement!.setAttribute('style', '--pyreon-bg: rgb(1, 2, 3); --pyreon-toast-bg: rgb(7, 8, 9)')
    expect(colors()).toEqual(['rgb(7, 8, 9)', 'rgb(26, 26, 26)'])
  })
})

describe('Toaster — render + a11y smoke', () => {
  it('renders the message into the DOM', async () => {
    toast('Saved!', { duration: 0 })
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Saved!')
  })

  it('container is a labeled region (no aria-live — toasts carry their own role)', async () => {
    toast('hi', { duration: 0 })
    await nextFrame()
    const region = document.querySelector('.pyreon-toast-container')
    expect(region?.getAttribute('aria-label')).toBe('Notifications')
    // The per-toast role provides the live announcement; the container must NOT
    // double it with aria-live.
    expect(region?.getAttribute('aria-live')).toBeNull()
  })

  it('info toast is a polite live region (role="status")', async () => {
    toast.info('fyi', { duration: 0 })
    await nextFrame()
    expect(toastEl()?.getAttribute('role')).toBe('status')
  })

  it('error toast is an assertive live region (role="alert")', async () => {
    toast.error('boom', { duration: 0 })
    await nextFrame()
    expect(toastEl()?.getAttribute('role')).toBe('alert')
  })
})

describe('Toaster — reactivity (regression: rows reflect store mutations)', () => {
  it('A) entering → visible: removes the --entering class after a frame', async () => {
    toast('Hello', { duration: 0 })
    await nextFrame()
    // The row must react to the entering→visible state promotion. Static-read
    // code leaves --entering forever (opacity:0 = invisible toast).
    expect(toastEl()?.classList.contains('pyreon-toast--entering')).toBe(false)
  })

  it('B) toast.update(message): the DOM text changes', async () => {
    const id = toast.loading('Loading...')
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Loading...')

    toast.update(id, { message: 'Done!' })
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Done!')
  })

  it('C) toast.update(type): the type className changes', async () => {
    const id = toast.loading('Working...')
    await nextFrame()
    expect(toastEl()?.classList.contains('pyreon-toast--info')).toBe(true)

    toast.update(id, { type: 'error', message: 'Failed' })
    await nextFrame()
    expect(toastEl()?.classList.contains('pyreon-toast--error')).toBe(true)
    expect(msgEl()?.textContent).toContain('Failed')
  })

  it('D) toast.promise: loading text transitions to the resolved message', async () => {
    // A DEFERRED promise — `Promise.resolve()` settles inside the first frame,
    // so the loading phase wouldn't be observable. We resolve it manually
    // AFTER asserting the loading text.
    let resolve!: (v: string) => void
    const p = new Promise<string>((r) => {
      resolve = r
    })
    toast.promise(p, { loading: 'Saving...', success: 'Saved!', error: 'Failed' })
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Saving...')

    resolve('ok')
    await p
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Saved!')
    expect(toastEl()?.classList.contains('pyreon-toast--success')).toBe(true)
  })
})

describe('Toaster — dismiss interaction', () => {
  it('clicking the × plays the leave animation, then removes the toast', async () => {
    toast('Bye', { duration: 0 })
    await nextFrame()
    expect(toastEl()).not.toBeNull()

    const dismissBtn = query<HTMLButtonElement>(document, '.pyreon-toast__dismiss')
    dismissBtn.click()

    // SOFT dismiss: the row stays mounted with the --exiting class (fade +
    // collapse) — it is NOT ripped out instantly.
    await nextFrame()
    expect(toastEl()).not.toBeNull()
    expect(toastEl()?.classList.contains('pyreon-toast--exiting')).toBe(true)

    // After the leave animation the hard removal drops it from the DOM.
    await wait(LEAVE_WAIT)
    expect(toastEl()).toBeNull()
  })

  it('auto-dismiss also plays the leave animation before removal', async () => {
    toast('Auto', { duration: 40 })
    await nextFrame()
    expect(toastEl()).not.toBeNull()

    // Wait past the 40ms auto-dismiss but within the leave window.
    await wait(80)
    expect(toastEl()?.classList.contains('pyreon-toast--exiting')).toBe(true)

    await wait(LEAVE_WAIT)
    expect(toastEl()).toBeNull()
  })

  it('toast.remove() removes instantly with no leave animation', async () => {
    const id = toast('Gone', { duration: 0 })
    await nextFrame()
    expect(toastEl()).not.toBeNull()

    toast.remove(id)
    await nextFrame()
    // Hard remove: no --exiting phase, gone on the next frame.
    expect(toastEl()).toBeNull()
  })

  it('action button is rendered once and fires its handler', async () => {
    let clicked = 0
    toast('Undo?', { duration: 0, action: { label: 'Undo', onClick: () => clicked++ } })
    await nextFrame()
    const btns = document.querySelectorAll('.pyreon-toast__action')
    expect(btns.length).toBe(1)
    ;(btns[0] as HTMLButtonElement).click()
    expect(clicked).toBe(1)
  })
})

describe('Toaster — description + icon', () => {
  it('renders a description line under the message', async () => {
    toast('Uploaded', { duration: 0, description: '3 files · 1.2 MB' })
    await nextFrame()
    expect(msgEl()?.textContent).toContain('Uploaded')
    expect(document.querySelector('.pyreon-toast__description')?.textContent).toContain(
      '3 files · 1.2 MB',
    )
  })

  it('renders a custom icon (VNode) before the message', async () => {
    toast('With icon', { duration: 0, icon: h('svg', { 'data-testid': 'my-icon' }) })
    await nextFrame()
    const iconWrap = document.querySelector('.pyreon-toast__icon')
    expect(iconWrap).not.toBeNull()
    expect(iconWrap?.querySelector('[data-testid="my-icon"]')).not.toBeNull()
  })

  it('no description div when no description was given', async () => {
    toast('Plain', { duration: 0 })
    await nextFrame()
    expect(document.querySelector('.pyreon-toast__description')).toBeNull()
  })

  it('renders a description ADDED LATER via toast.update (reactive gate, was frozen)', async () => {
    // Regression: the `<Show>` that decides whether the description container
    // exists was gated on a boolean captured ONCE from the setup snapshot
    // (`hasDescription`), while `description` is a mutable field `toast.update`
    // patches. So a description added after creation never mounted its <div>,
    // even though the inner content thunk reads `live()` correctly. The gate is
    // now `when={() => live()?.description != null}` — reactive.
    const id = toast('Loading…', { duration: 0 }) // created with NO description
    await nextFrame()
    expect(document.querySelector('.pyreon-toast__description')).toBeNull()

    toast.update(id, { description: '3 files · 1.2 MB' })
    await nextFrame()
    expect(document.querySelector('.pyreon-toast__description')?.textContent).toContain(
      '3 files · 1.2 MB',
    )
  })
})

// ─── Visibility hold ────────────────────────────────────────────────────────

/**
 * The clock must not run while the tab is backgrounded.
 *
 * This is the Toaster's WIRING, not the store's arithmetic — the store's
 * per-source hold is unit-tested in `pause-sources.test.ts`, and passes there
 * whether or not anything ever calls it with `'hidden'`. Only a mounted Toaster
 * can prove the listener exists, so the spec lives here.
 *
 * `document.visibilityState` is read-only in a real browser, so the getter is
 * replaced for the duration of the test and the event dispatched by hand — the
 * handler reads the property, so the override is what it sees.
 */
describe('Toaster — a hidden tab suspends the auto-dismiss clock', () => {
  let restore: (() => void) | undefined

  const setVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    })
    // A silently-failed redefinition would make every assertion below vacuous,
    // so read it back before dispatching.
    if (document.visibilityState !== state) {
      throw new Error(`visibilityState override did not take (${document.visibilityState})`)
    }
    restore = () => Reflect.deleteProperty(document, 'visibilityState')
    document.dispatchEvent(new Event('visibilitychange'))
  }

  afterEach(() => {
    restore?.()
    restore = undefined
  })

  it('a toast raised before the tab is hidden is still there on return', async () => {
    toast('background me', { duration: 120 })
    await nextFrame()
    expect(toastEl()).not.toBeNull()

    setVisibility('hidden')
    expect(document.visibilityState, 'the getter override did not take').toBe('hidden')

    await wait(120 + LEAVE_WAIT)
    expect(toastEl(), 'the toast expired unseen while the tab was hidden').not.toBeNull()
    expect(toastEl()?.className).not.toContain('--exiting')

    setVisibility('visible')
    await wait(120 + LEAVE_WAIT)
    expect(toastEl(), 'the clock never restarted after the tab came back').toBeNull()
  })

  it('the hidden hold does not defeat pause-on-hover bookkeeping', async () => {
    // Both holds outstanding, then the tab comes back while the pointer is
    // still over the stack: the clock must stay suspended.
    toast('hovered and hidden', { duration: 120 })
    await nextFrame()
    const region = query(document, '.pyreon-toast-container')
    region.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    setVisibility('hidden')
    setVisibility('visible')

    await wait(120 + LEAVE_WAIT)
    expect(toastEl(), 'the reveal resumed the clock under the pointer').not.toBeNull()
  })
})

describe('Toaster — the clock after what held it is gone', () => {
  const hover = (): void => void query(document, '.pyreon-toast-container').dispatchEvent(new MouseEvent('mouseenter'))
  const focus = (): void => query(document, '.pyreon-toast__dismiss').focus()

  it.each([['pointer', hover], ['focus', focus]] as const)('a Toaster that goes with the %s inside does not stop later toasts', async (_name, enter) => {
    toast('read', { duration: 80 })
    await nextFrame()
    enter()
    await wait(80 + LEAVE_WAIT)
    expect(toastEl(), 'the toast was not held').not.toBeNull()

    dispose()
    dispose = mount(h(Toaster, {}), container)
    toast('later', { duration: 80 })
    await wait(80 + LEAVE_WAIT)
    expect(toastEl()).toBeNull()
  })
})

describe('Toaster — props that change', () => {
  it('moves the stack to another corner of the window, with another distance and gap', async () => {
    dispose()
    const at = signal<'top-left' | 'bottom-right'>('top-left')
    const space = signal(10)
    const props = Object.defineProperties({}, {
      position: { get: at, enumerable: true, configurable: true },
      offset: { get: space, enumerable: true, configurable: true },
      gap: { get: space, enumerable: true, configurable: true },
    })
    dispose = mount(h(Toaster, props), container)
    toast('one', { duration: 0 })
    toast('two', { duration: 0 })
    await wait(LEAVE_WAIT)
    const box = () => document.querySelector('.pyreon-toast-container')!.getBoundingClientRect()
    const between = () => {
      const [a, b] = [...document.querySelectorAll('.pyreon-toast')].map((one) => one.getBoundingClientRect()).sort((x, y) => x.top - y.top)

      return Math.round(b!.top - a!.bottom)
    }
    expect([Math.round(box().top), Math.round(box().left), between()]).toEqual([10, 10, 10])
    at.set('bottom-right')
    space.set(30)
    const { clientWidth, clientHeight } = document.documentElement
    expect([Math.round(clientHeight - box().bottom), Math.round(clientWidth - box().right), between()]).toEqual([30, 30, 30])
  })
})
