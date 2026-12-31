/**
 * A condition whose test is one signal, and a prop that is one signal, belong to their content as a text does: they rest
 * while the content leaves, and what fails in their computed reaches the `<ErrorBoundary>`. With real animations.
 */
import { h } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { LeavingCard, LeavingSaved, PARTS, type User } from './fixtures/conditions-in-content.fixture'

const css = document.createElement('style')
css.textContent = '.card-leave-active { transition: opacity 150ms linear; } .card-leave-to { opacity: 0; }'
document.head.append(css)

let host: HTMLElement
let stop: () => void
/** What the error handler of the app hears. */
let told: string[]

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  told = []
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  stop()
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  host.remove()
})

const content = (): string | undefined => host.querySelector('section')?.innerHTML
const halfway = () => new Promise<void>((done) => setTimeout(done, 60))

describe('content that leaves with an animation', () => {
  it('keeps its conditions and what its components got until it is gone', async () => {
    const user = signal<User | null>({ name: 'Ann', isAdmin: true })
    stop = mount(h(LeavingCard, { user }), host)
    const before = content()
    expect(host.querySelector('section')?.textContent).toBe('AnnAdminMay deleteAdmin')

    user.set(null)
    expect(content()).toBe(before)
    await halfway()
    expect(content()).toBe(before)
    expect(Number(getComputedStyle(host.querySelector('section')!).opacity)).toBeLessThan(1)

    await vi.waitFor(() => expect(host.querySelector('section')).toBeNull())
    expect(told).toEqual([])
  })

  it('shows what is there now when the leave is cancelled', async () => {
    const user = signal<User | null>({ name: 'Ann', isAdmin: true })
    stop = mount(h(LeavingCard, { user }), host)
    user.set(null)
    await halfway()
    user.set({ name: 'Bob', isAdmin: false })
    expect(host.querySelector('section')?.textContent).toBe('BobGuestGuest')
    expect(told).toEqual([])
  })

  it('does not turn to its other side when its own test takes it away', async () => {
    const message = signal('ok')
    stop = mount(h(LeavingSaved, { message }), host)
    message.set('')
    await halfway()
    expect(host.querySelector('section')?.textContent).toBe('Saved')
    await vi.waitFor(() => expect(host.querySelector('section')).toBeNull())
  })
})

describe('a computed that fails in an update', () => {
  it.each(Object.keys(PARTS) as (keyof typeof PARTS)[])('%s: the boundary around it shows it', (part) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = signal<User | null>({ name: 'Ann', isAdmin: true })
    stop = mount(h(PARTS[part], { user }), host)
    expect(host.querySelector('strong')).toBeNull()
    user.set(null)
    expect(host.querySelector('strong')?.textContent).toContain('null')
    expect(told).toEqual([])
  })
})
