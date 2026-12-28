/**
 * `useHead` in an async component that is mounted (client navigation to a content page): its tags are written, and
 * they leave with the page. A page with `robots: noindex` left the tag on every page after it.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { HeadProvider, useHead } from '../index'
import type { UseHeadInput } from '../index'

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

const robots = (): string | undefined =>
  document.head.querySelector('meta[name=robots]')?.getAttribute('content') ?? undefined

const HIDDEN: UseHeadInput = { title: 'Page', meta: [{ name: 'robots', content: 'noindex' }] }

/** The tags are known after the wait, as in a content page. */
const Late = (async () => {
  const input = signal<UseHeadInput>({})
  useHead(() => input())
  await Promise.resolve()
  input.set(HIDDEN)

  return h('p', null, 'page')
}) as unknown as ComponentFn

const Static = (async () => {
  useHead(HIDDEN)
  await Promise.resolve()

  return h('p', null, 'page')
}) as unknown as ComponentFn

const Other = () => {
  useHead({ title: 'Other' })

  return h('p', null, 'other')
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.title = ''
})

describe.each([
  ['a function', Late],
  ['an object', Static],
])('useHead(%s) in an async page', (_, Page) => {
  it('its tags are there with the page and leave with it', async () => {
    const host = document.createElement('div')
    const at = signal('page')
    const stop = mount(
      h(HeadProvider, null, h('div', null, () => (at() === 'page' ? h(Page, null) : h(Other, null)))),
      host,
    )
    await settle()
    expect(host.textContent).toBe('page')
    expect(document.title).toBe('Page')
    expect(robots()).toBe('noindex')

    at.set('other')
    await settle()
    expect(document.title).toBe('Other')
    expect(robots()).toBeUndefined()
    stop()
  })

  it('left before the promise answers: no tag of it stays', async () => {
    const at = signal('page')
    const stop = mount(
      h(HeadProvider, null, h('div', null, () => (at() === 'page' ? h(Page, null) : h(Other, null)))),
      document.createElement('div'),
    )
    at.set('other')
    await settle()
    expect(document.title).toBe('Other')
    expect(robots()).toBeUndefined()
    stop()
  })
})
