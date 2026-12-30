/** @jsxImportSource @pyreon/core */
/** A component with `provider: true` under a real mouse: its own `.styles()` follows it. The rest is in `provider-own-flags.test.ts`. */
import { h } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import '@pyreon/unistyle'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { rocketstyle } from '../index'

const [IDLE, HOVER, PRESSED] = ['rgb(1, 0, 0)', 'rgb(2, 0, 0)', 'rgb(3, 0, 0)']

it('shows the mouse, the pressed button, and lets go of both', async () => {
  const Row = rocketstyle()({ name: 'FlagRow', component: 'button' as never })
    .config({ provider: true } as never)
    .styles(((css: any) => css`
      color: ${({ $rocketstate: { pseudo } }: any) => (pseudo.pressed ? PRESSED : pseudo.hover ? HOVER : IDLE)};
    `) as never)
  const seen: string[] = []
  const { container } = mountInBrowser(() =>
    h('div', { style: 'padding: 40px' }, h('button', { id: 'before' }, 'before'), h(Row as never, { onClick: () => seen.push(color()) } as never, 'row')),
  )
  const el = query(container, '[data-rocketstyle]')
  const color = () => getComputedStyle(el).color
  let down = ''
  // The state is on the page when the event has gone through.
  const watch = new MutationObserver(() => (down ||= color() === PRESSED ? 'pressed' : ''))
  watch.observe(el, { attributes: true, attributeFilter: ['class'] })
  expect(color()).toBe(IDLE)
  await userEvent.hover(el)
  expect(color()).toBe(HOVER)
  await userEvent.click(el, { delay: 50 })
  watch.disconnect()
  expect(down).toBe('pressed')
  expect(seen).toEqual([HOVER])
  await userEvent.hover(query(container, '#before'))
  expect(color()).toBe(IDLE)
})
