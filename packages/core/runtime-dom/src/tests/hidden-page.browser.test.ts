/**
 * Real browsers, CI runs it in three: after a sign-out that failed the page is
 * hidden and loaded again. When it stays (here the reload is cancelled, as by
 * a visitor who chooses to stay) nothing of it may be seen, and a key press is
 * still heard, because that is what loads the page. What a browser hides, and
 * whether it gives a hidden document a key, happy-dom does not know.
 */
import { h, Show } from '@pyreon/core'
import { registerReset, resetScope, signal } from '@pyreon/reactivity'
import type {} from '@vitest/browser-playwright'
import { cdp, server, userEvent } from 'vitest/browser'
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '../index'

const undo: (() => void)[] = []

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  vi.restoreAllMocks()
})

/** Every load of the page from now on, cancelled. */
function loads(): Event[] {
  const { navigation } = globalThis as unknown as { navigation: EventTarget }
  const seen: Event[] = []
  const stay = (event: Event & { navigationType?: string }): void => {
    if (event.navigationType !== 'reload') return // `history.replaceState` is one too.
    event.preventDefault()
    seen.push(event)
  }
  navigation.addEventListener('navigate', stay)
  undo.push(() => navigation.removeEventListener('navigate', stay))

  return seen
}

/** A reset that fails until it is told that all is well. */
function fails(): () => void {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let fine = false
  undo.push(registerReset(() => {
    if (!fine) throw new Error('no backend')
  }))

  return () => void (fine = true)
}

function put<T extends HTMLElement>(el: T, into: Element): T {
  el.textContent = 'Ada'
  el.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%'
  into.append(el)
  undo.push(() => el.remove())

  return el
}

it.each([
  ['what comes beside the body', () => put(document.createElement('div'), document.documentElement)],
  ['a dialog that is opened later', () => {
    const dialog = put(document.createElement('dialog'), document.body)
    dialog.showModal()

    return dialog
  }],
])('a page that stays shows nothing, not even %s, and a key press loads it', async (_what, open) => {
  const asked = loads()
  const mark = (): string | null => sessionStorage.getItem('pyreon:reset-loaded')
  const isFine = fails()
  // A browser keeps what stands in the fields for the next document. The app hears nothing of it when they go.
  const field = document.createElement('input')
  document.body.append(field)
  undo.push(() => field.remove())
  await userEvent.type(field, 'Ada')
  const heard = vi.fn()
  for (const type of ['input', 'change', 'blur', 'focusout']) field.addEventListener(type, heard)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  await vi.waitFor(() => expect(asked).toHaveLength(1))
  expect([document.querySelectorAll('input').length, heard.mock.calls]).toEqual([0, []])

  const ada = open()
  expect(ada.checkVisibility()).toBe(false)
  expect(document.elementFromPoint(20, 20)).toBe(document.documentElement)
  await userEvent.keyboard('a')
  await vi.waitFor(() => expect(asked).toHaveLength(2))
  expect(mark()).not.toBeNull()

  // A later reset clears everything: the page is back, and once somebody uses it, the next one is like any other.
  isFine()
  await resetScope('user')
  expect([ada.checkVisibility(), field.isConnected]).toEqual([true, false])
  await userEvent.keyboard('b')
  await vi.waitFor(() => expect(mark()).toBeNull())
  expect([field.isConnected, field.value]).toEqual([true, 'Ada'])
  expect(asked).toHaveLength(2)
})

it.each([
  ['in a <Show>', (isOpen: () => boolean) => h(Show, { when: isOpen }, h('input', { name: 'extra' }))],
  ['behind a condition', (isOpen: () => boolean) => () => (isOpen() ? h('input', { name: 'extra' }) : null)],
  ['of a component behind a condition', (isOpen: () => boolean) => () => (isOpen() ? h(Extra, null) : null)],
])('a field %s that goes while the page is hidden does not come back with it, and a form is not sent without its fields', async (_what, extra) => {
  loads()
  const isFine = fails()
  const isOpen = signal(true)
  const sent = vi.fn((event: Event) => event.preventDefault())
  const root = document.createElement('div')
  document.body.append(root)
  undo.push(() => root.remove())
  undo.push(mount(h('form', { onSubmit: sent }, h('input', { name: 'name', required: true }), extra(isOpen), h('button', null, 'Save')), root))
  const form = root.querySelector('form')!
  const names = (): string[] => [...form.querySelectorAll('input')].map((field) => field.name)
  expect(names()).toEqual(['name', 'extra'])

  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  isOpen.set(false)
  form.requestSubmit() // Nothing is required any more.
  isFine()
  await resetScope('user')
  await userEvent.keyboard('b')
  await vi.waitFor(() => expect(names()).toEqual(['name']))
  form.requestSubmit() // The browser stops this one: the name is missing again.
  expect(sent).not.toHaveBeenCalled()
  isOpen.set(true)
  expect(names()).toEqual(['name', 'extra'])
})

/** The visitor stays, a later reset works, and the page is shown without its field: "Save" is where "Delete" is once that is back. */
async function pressesSave(press: (save: HTMLElement) => Promise<unknown>): Promise<void> {
  loads()
  const isFine = fails()
  const root = document.createElement('div')
  root.style.cssText = 'position: fixed; inset: 0; background: white'
  root.innerHTML = '<input><button>Delete</button><button>Save</button>'
  document.body.append(root)
  undo.push(() => root.remove())
  const pressed: string[] = []
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    el.style.cssText = 'display: block; box-sizing: border-box; width: 100%; height: 60px'
    el.addEventListener('click', () => pressed.push(el.textContent))
  }
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  isFine()
  await resetScope('user')
  const [save] = [...root.querySelectorAll('button')].reverse()
  expect([root.querySelector('input'), save!.getBoundingClientRect().top]).toEqual([null, 60])
  await press(save!)
  await vi.waitFor(() => expect(pressed).toEqual(['Save']))
  expect([root.querySelector('input')?.isConnected, save!.getBoundingClientRect().top]).toEqual([true, 120])
}

// `force`: Playwright does not press once more when the page has moved.
it('a click that brings the fields back hits what the visitor pressed', () => pressesSave((save) => userEvent.click(save, { force: true })))

it.runIf(server.browser === 'chromium')('and so does a tap', () =>
  pressesSave(async (save) => {
    const { left, top } = save.getBoundingClientRect()
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: left + 40, y: top + 30, id: 1 }] })
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }))

function Extra() {
  return h('input', { name: 'extra' })
}
