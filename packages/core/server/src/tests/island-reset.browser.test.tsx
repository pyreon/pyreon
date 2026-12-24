/**
 * `resetScope('user')` on a page of islands, in real Chromium: an island that
 * still waits (for idle time, to be seen, for an interaction, for its code)
 * never starts with the props the server wrote for the user who left, and its
 * element leaves the page with them. An island that runs stays, and so does
 * one that an app rendered.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateIslands } from '../client'
import { island } from '../island'

type Loader = () => Promise<{ default: ComponentFn }>

const started: string[] = []

const Isle = ((props: { user: string }) => {
  started.push(props.user)

  return h('button', { type: 'button' }, props.user)
}) as unknown as ComponentFn

const ready: Loader = async () => ({ default: Isle })

/** Code that arrives when the test says so, once for every island that asks. */
const slow = (): { load: Loader; arrive: () => void; asked: () => number } => {
  let arrive = (): void => {}
  let asked = 0
  const code = new Promise<{ default: ComponentFn }>((resolve) => {
    arrive = () => resolve({ default: Isle })
  })

  return {
    load: () => {
      asked++

      return code
    },
    arrive,
    asked: () => asked,
  }
}

const marker = (user: string, hydrate: string): string =>
  `<pyreon-island data-component="Isle" data-hydrate="${hydrate}" data-props='{"user":"${user}"}'><button type="button">${user}</button></pyreon-island>`

const ends: (() => void)[] = []

/** The page as the server wrote it, with its islands scheduled. */
const open = (html: string, Isle: Loader = ready): (() => void) => {
  document.body.innerHTML = html
  const stop = hydrateIslands({ Isle })
  ends.push(stop)

  return stop
}

/** The document is still arriving, until the returned function says that it has. */
const arriving = (): (() => void) => {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' })

  return () => {
    Reflect.deleteProperty(document, 'readyState')
    document.dispatchEvent(new Event('DOMContentLoaded'))
  }
}

const signOut = () => resetScope('user', { tabs: false })
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const elements = () => document.querySelectorAll('pyreon-island').length

afterEach(async () => {
  for (const end of ends.splice(0)) end()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  started.length = 0
  // The next test has a document of its own.
  await resetScope('test')
})

describe('a waiting island ends with the user it was rendered for', () => {
  it('idle: the idle time that comes later starts nothing', async () => {
    const queued: IdleRequestCallback[] = []
    vi.spyOn(window, 'requestIdleCallback').mockImplementation((run) => queued.push(run))
    open(marker('Ada', 'idle'))
    expect(queued).toHaveLength(1)

    await signOut()
    for (const run of queued) run({ didTimeout: false, timeRemaining: () => 50 })
    await sleep(20)
    expect(started).toEqual([])
    expect(elements()).toBe(0)
  })

  it('visible: scrolling to where it was starts nothing', async () => {
    open(`<div style="height: 5000px"></div>${marker('Ada', 'visible')}<p id="end">end</p>`)
    await sleep(50)
    expect(started).toEqual([])

    await signOut()
    document.getElementById('end')!.scrollIntoView()
    await sleep(100)
    expect(started).toEqual([])
    expect(elements()).toBe(0)
  })

  it('interaction: its element is gone, so nothing can wake it', async () => {
    open(marker('Ada', 'interaction'))
    const button = document.querySelector('button')!
    await signOut()
    button.click()
    await sleep(20)
    expect(started).toEqual([])
    expect(document.body.textContent).toBe('')
  })

  it('two islands of one chunk that is on its way', async () => {
    const code = slow()
    open(marker('Ada', 'load') + marker('Ada', 'load'), code.load)
    expect(code.asked()).toBe(2)

    await signOut()
    code.arrive()
    await sleep(20)
    expect(started).toEqual([])
    expect(elements()).toBe(0)
  })

  it('a chunk that arrives while the reset runs', async () => {
    const code = slow()
    open(marker('Ada', 'load'), code.load)
    const reset = signOut()
    code.arrive()
    await reset
    await sleep(20)
    expect(started).toEqual([])
  })

  it('one in a streamed part that is still in its `<template>`', async () => {
    open(`<p id="slot">loading</p><template id="part">${marker('Ada', 'load')}<p>part</p></template>`)
    await signOut()
    const { content } = document.querySelector<HTMLTemplateElement>('#part')!
    document.getElementById('slot')!.replaceWith(content)
    ends.push(hydrateIslands({ Isle: ready }))
    await sleep(20)
    expect(document.body.textContent).toBe('part')
    expect(started).toEqual([])
  })

  it('a `<template>` in an `<svg>`, which has no content of its own, is no obstacle', async () => {
    open(`<svg><template><g></g></template></svg>${marker('Ada', 'interaction')}`)
    await expect(signOut()).resolves.toBeUndefined()
    expect(elements()).toBe(0)
  })

  it('one in a part of the document that arrives after the reset; what comes after the document starts', async () => {
    const arrived = arriving()
    open('')
    await signOut()
    document.body.insertAdjacentHTML('beforeend', `<section>${marker('Ada', 'load')}<p>part</p></section>`)
    await Promise.resolve()
    ends.push(hydrateIslands({ Isle: ready }))
    await sleep(20)
    expect(document.body.textContent).toBe('part')
    expect(started).toEqual([])

    arrived()
    document.body.insertAdjacentHTML('beforeend', marker('Grace', 'load'))
    ends.push(hydrateIslands({ Isle: ready }))
    await vi.waitFor(() => expect(started).toEqual(['Grace']))
  })

  it('a later hydrateIslands() finds the islands of the new user only', async () => {
    const stop = open(marker('Ada', 'interaction'))
    await signOut()
    stop()
    document.body.insertAdjacentHTML('beforeend', marker('Grace', 'load'))
    ends.push(hydrateIslands({ Isle: ready }))
    await vi.waitFor(() => expect(started).toEqual(['Grace']))
    expect(elements()).toBe(1)
  })
})

describe('what stays', () => {
  it('an island that runs, a `never` island and plain HTML', async () => {
    open(`<p>plain</p>${marker('Ada', 'load')}<pyreon-island data-component="Still" data-hydrate="never"><i>still</i></pyreon-island>`)
    await vi.waitFor(() => expect(started).toEqual(['Ada']))
    await signOut()
    expect(document.body.textContent).toBe('plainAdastill')
  })

  it('an island that an app rendered: it still starts when it is used', async () => {
    document.body.innerHTML = '<div id="shell"></div>'
    const Own = island(ready as never, { name: 'Isle', hydrate: 'interaction' }) as unknown as ComponentFn<{ user: string }>
    ends.push(mount(h('footer', null, h(Own, { user: 'Ada' })), document.getElementById('shell')!))
    await vi.waitFor(() => expect(document.querySelector('[data-island-state="awaiting-interaction"]')).not.toBeNull())

    await signOut()
    document.querySelector<HTMLElement>('pyreon-island')!.click()
    await vi.waitFor(() => expect(started).toEqual(['Ada']))
  })

  it('without a user reset nothing leaves: `resetScope` of a test keeps the page', async () => {
    open(marker('Ada', 'interaction'))
    await resetScope('test')
    document.querySelector('button')!.click()
    await vi.waitFor(() => expect(started).toEqual(['Ada']))
  })
})
