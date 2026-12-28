/** A shadow root is a place to mount into, as an element is: its handlers run and it is empty again afterwards. */
import { For, h, Portal, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '../index'

const click = (root: ShadowRoot) =>
  root.querySelector('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))

describe('a shadow root as the container', () => {
  let host: HTMLElement
  let root: ShadowRoot
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = host.attachShadow({ mode: 'open' })
  })
  afterEach(() => host.remove())

  it('mount()', () => {
    const onClick = vi.fn()
    const unmount = mount(h('b', { onClick }, 'x'), root)
    click(root)

    expect(onClick).toHaveBeenCalledTimes(1)
    unmount()
    expect(root.querySelector('b')).toBeNull()
  })

  it('what goes away inside it leaves the page', () => {
    const on = signal(true)
    const word = signal<string | null>('text')
    const rows = signal([1, 2, 3])
    const unmount = mount(
      [
        h(Show, { when: () => on() }, h('b', null, 'x')),
        () => (on() ? h('i', null, 'y') : null),
        () => word(),
        h(For, { each: () => rows(), by: (row: number) => row, children: (row: number) => h('u', null, row) }),
      ],
      root,
    )
    const shown = () => root.innerHTML.replace(/<!--.*?-->/g, '')

    expect(shown()).toBe('<b>x</b><i>y</i>text<u>1</u><u>2</u><u>3</u>')
    on.set(false)
    word.set(null)
    rows.set([3])
    expect(shown()).toBe('<u>3</u>')
    on.set(true)
    word.set('again')
    expect(shown()).toBe('<b>x</b><i>y</i>again<u>3</u>')
    unmount()
    expect(shown()).toBe('')
  })

  it('hydrateRoot()', () => {
    const onClick = vi.fn()
    root.innerHTML = '<b>x</b>'
    const served = root.querySelector('b')
    const unmount = hydrateRoot(root, h('b', { onClick }, 'x'))
    click(root)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(root.querySelector('b')).toBe(served)
    unmount()
  })

  it('<Portal target>', () => {
    const onClick = vi.fn()
    const onOutside = vi.fn()
    const app = document.createElement('div')
    document.body.append(app)
    const unmount = mount(
      h('p', { onClick: onOutside }, h(Portal, { target: root }, h('b', { onClick }, 'x'))),
      app,
    )
    click(root)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onOutside).not.toHaveBeenCalled()
    unmount()
    expect(root.childNodes).toHaveLength(0)
    app.remove()
  })

  it('a <Portal> in a page whose own root is the shadow root runs a handler once', () => {
    const onClick = vi.fn()
    const unmount = mount(h('p', null, h(Portal, { target: root }, h('b', { onClick }, 'x'))), root)
    click(root)

    expect(onClick).toHaveBeenCalledTimes(1)
    unmount()
  })
})
