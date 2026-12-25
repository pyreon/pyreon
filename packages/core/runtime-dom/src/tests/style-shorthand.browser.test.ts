/**
 * A style object whose names overlap: `margin` and `marginTop`. After every
 * change the element has what a fresh mount of the new object gives.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'

type Styles = Record<string, string | number | null>

const PAIRS: Record<string, [Styles, Styles]> = {
  margin: [{ margin: 9 }, { marginTop: 4 }],
  background: [{ background: 'red' }, { backgroundColor: 'blue' }],
  border: [{ border: '1px solid red' }, { borderColor: 'blue' }],
  overflow: [{ overflow: 'hidden' }, { overflowX: 'auto' }],
  transition: [{ transition: 'color 1s' }, { transitionDuration: '2s' }],
  inset: [{ inset: 0 }, { left: 4 }],
  flex: [{ flex: '1 1 0' }, { flexGrow: 2 }],
  'both in one object': [{ margin: 9, marginTop: 4 }, { margin: 1 }],
  'the long one first': [{ marginTop: 4, margin: 9 }, { marginTop: 5 }],
  'the long one as null': [{ margin: 9, marginTop: null }, { marginTop: 4, margin: null }],
}

const page = (style: Styles | (() => Styles)) => {
  const { container, unmount } = mountInBrowser(h('p', { style }))
  const { style: declaration } = container.querySelector('p')!

  return { read: () => declaration.cssText, unmount }
}

function freshText(style: Styles): string {
  const { read, unmount } = page(style)
  const text = read()
  unmount()

  return text
}

it('a null in the object is as if the name was not there, as in the markup of a server', () => {
  expect(freshText({ margin: 9, marginTop: null })).toBe('margin: 9px;')
})

it.each(Object.keys(PAIRS))('%s', async (name) => {
  const [first, second] = PAIRS[name]!
  const style = signal(first)
  const { read, unmount } = page(() => style())
  expect(read()).not.toBe('')
  for (const next of [second, first, second]) {
    style.set(next)
    await flush()
    expect(read()).toBe(freshText(next))
  }

  unmount()
})
