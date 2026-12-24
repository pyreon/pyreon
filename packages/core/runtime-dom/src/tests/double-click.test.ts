/**
 * `onDoubleClick` is `onDblClick` on an element the compiler makes. A handler
 * that comes through `h()`, a spread or hydration has to be the same.
 */
import { h } from '@pyreon/core'
import { hydrateRoot, mount } from '../index'

function twice(root: Element, handled: () => number) {
  root.querySelector('b')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))

  return handled()
}

describe('onDoubleClick', () => {
  let root: HTMLElement
  beforeEach(() => {
    root = document.createElement('div')
    document.body.append(root)
  })
  afterEach(() => root.remove())

  it.each(['onDoubleClick', 'onDblClick'])('%s runs on an element made with h()', (name) => {
    const onDouble = vi.fn()
    const unmount = mount(h('b', { [name]: onDouble }, 'x'), root)

    expect(twice(root, () => onDouble.mock.calls.length)).toBe(1)
    unmount()
  })

  it('runs on an element that was hydrated', () => {
    const onDouble = vi.fn()
    root.innerHTML = '<b>x</b>'
    const unmount = hydrateRoot(root, h('b', { onDoubleClick: onDouble }, 'x'))

    expect(twice(root, () => onDouble.mock.calls.length)).toBe(1)
    unmount()
  })

  it('leaves the names of other events alone', () => {
    const onTap = vi.fn()
    const unmount = mount(h('b', { onDoubleClickEnd: onTap }, 'x'), root)
    root.querySelector('b')!.dispatchEvent(new Event('doubleclickend'))

    expect(onTap).toHaveBeenCalledTimes(1)
    unmount()
  })
})
