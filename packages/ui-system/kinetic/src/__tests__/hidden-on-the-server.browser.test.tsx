/** What the server sent hidden and the browser has open is really visible. */
import type { VNode } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'
import { fade, kinetic } from '../index'
import Transition from '../Transition'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const Fade = kinetic('div').preset(fade)
const Classes = kinetic('div').leaveClass({ active: 'leave', to: 'gone' })

type Show = { show: () => boolean }

const pages: [string, string, (p: Show) => VNode][] = [
  ['a preset', '<div style="opacity: 0">text</div>', (p) => h(Fade, p, 'text')],
  ['a class', '<div class="gone">text</div>', (p) => h(Classes, p, 'text')],
  [
    '<Transition>',
    '<div class="gone" style="opacity: 0">text</div>',
    (p) => h(Transition, { ...p, enterStyle: { opacity: 0 }, enterToStyle: { opacity: 1 }, leaveTo: 'gone' }, h('div', null, 'text')),
  ],
]

it.each(pages)('%s: open in the browser, hidden from the server', async (_name, html, page) => {
  const sheet = document.createElement('style')
  sheet.textContent = '.gone { opacity: 0 }'
  const host = document.createElement('div')
  document.body.append(sheet, host)
  host.innerHTML = html
  const sent = host.firstElementChild as HTMLElement
  expect(getComputedStyle(sent).opacity).toBe('0')

  const show = signal(true)
  const dispose = hydrateRoot(host, page({ show }))
  await flush()
  const el = host.firstElementChild as HTMLElement
  expect(el.textContent).toBe('text')
  expect(getComputedStyle(el).opacity).toBe('1')

  show.set(false)
  await wait(700)
  show.set(true)
  await wait(700)
  expect(getComputedStyle(host.firstElementChild as HTMLElement).opacity).toBe('1')
  dispose()
  host.remove()
  sheet.remove()
})
