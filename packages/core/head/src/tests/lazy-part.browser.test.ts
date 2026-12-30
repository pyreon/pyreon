/**
 * #5555 in a real browser: the part of the page whose code still loads stays styled, by a stylesheet and by a `<style>`.
 * The HTML is what `renderWithHead` writes.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, lazy, Suspense } from '@pyreon/core'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { HeadProvider, useHead } from '../index'

const href = URL.createObjectURL(new Blob(['.reviews { color: rgb(1, 2, 3) }'], { type: 'text/css' }))
const css = '.reviews { width: 123px }'
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

const Reviews: ComponentFn = () => {
  useHead({ link: [{ rel: 'stylesheet', href }], style: [{ key: 'reviews', children: css }] })

  return h('section', { class: 'reviews' }, 'Reviews')
}

const ranges = { lazy: ['<!--$--><!--$-->', '<!--/$--><!--/$-->'], async: ['<!--$pas-->', '<!--$pae-->'] }
const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
  for (const el of document.head.querySelectorAll('[data-pyreon-head]')) el.remove()
})

describe.each(['lazy', 'async'] as const)('a part with %s code', (kind) => {
  it('is styled from the first paint on, and its stylesheet is asked for once', async () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      `<link rel="stylesheet" href="${href}" data-pyreon-head="link|stylesheet|${href}||||" /><style data-pyreon-head="key:style:reviews">${css}</style>`,
    )
    const [open, close] = ranges[kind]
    const root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = `<main>${open}<section class="reviews">Reviews</section>${close}</main>`
    const section = query(root, 'section')
    const sent = [...document.head.querySelectorAll('[data-pyreon-head]')]
    const look = () => [getComputedStyle(section).color, getComputedStyle(section).width, section.isConnected]
    const styled = ['rgb(1, 2, 3)', '123px', true]
    await expect.poll(look).toEqual(styled)

    let load = () => {}
    const code = new Promise<ComponentFn>((resolve) => {
      load = () => resolve(Reviews)
    })
    const Lazy = lazy(async () => ({ default: await code }))
    const Async = (async () => h(await code, null)) as unknown as ComponentFn
    const Page: ComponentFn = () => {
      useHead({ title: 'Product' })

      return h('main', null, kind === 'lazy' ? h(Suspense, { fallback: 'Loading' }, h(Lazy, null)) : h(Async, null))
    }
    ends.push(hydrateRoot(root, h(HeadProvider, null, h(Page, null))), () => root.remove())
    await settle()
    expect(document.title).toBe('Product')
    expect(look()).toEqual(styled)

    load()
    await settle()
    expect(look()).toEqual(styled)
    expect([...document.head.querySelectorAll('[data-pyreon-head]')]).toEqual(sent)
  })
})
