// A checklist with a callout in one item, through the real pipeline, hydrated in real Chromium.
//
// `renderToString` cannot run in the page (runtime-server imports node:async_hooks), so the server's markup comes from a
// client mount into a detached element, as in the format and ambient suites. What the server writes for the same
// shapes is in `lists.test.ts`.
import { h } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

// This package's Node runner picks up `*.browser.test.tsx` as well, and it has no plugin for `.md`.
const inRealBrowser = typeof navigator !== 'undefined' && !/HappyDOM/i.test(navigator.userAgent)

describe.runIf(inRealBrowser)('a checklist in Chromium', () => {
  it('hydrates on its own markup, and each box is named by its text', async () => {
    const pages = import.meta.glob('./pages/*.md')
    const { default: Page } = (await pages['./pages/checklist.md']!()) as { default: () => unknown }
    const scratch = document.createElement('div')
    const unmount = mount(h(Page as never, null), scratch)
    const html = scratch.innerHTML
    unmount()

    const el = document.createElement('div')
    document.body.append(el)
    el.innerHTML = html
    const before = [...el.querySelectorAll('ul, ol, li, label, input, aside, a')]
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((info) => mismatches.push(info))
    const cleanup = hydrateRoot(el, h(Page as never, null))

    expect(mismatches).toEqual([])
    expect([...el.querySelectorAll('ul, ol, li, label, input, aside, a')]).toEqual(before)
    expect(before.every((node, i) => el.querySelectorAll('ul, ol, li, label, input, aside, a')[i] === node)).toBe(true)

    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
    expect(boxes.map((box) => [box.labels?.[0]?.textContent?.trim(), box.checked])).toEqual([
      ['done, see the notes', true],
      ['to do', false],
      ['first', false],
    ])
    expect(el.querySelector('li aside')?.textContent).toContain('Before you start')

    cleanup()
    off()
    el.remove()
  })
})
