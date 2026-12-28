// @vitest-environment happy-dom
/** What a Portal does in the browser: where its content stands, and what is left of it. The renderer is a small one of this file. */
import { _abortOwnerFrame, _closeOwnerFrame, _openOwnerFrame } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runWithHooks } from '../component'
import { provide } from '../context'
import { h } from '../h'
import { Portal, type PortalHost, PortalListenerContext, type PortalProps, type PortalVNodeProps, PortalWrapperContext } from '../portal'
import type { ComponentFn, VNode, VNodeChild } from '../types'
import { createUniqueId } from '../unique-id'

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  document.body.innerHTML = ''
})

/** Mounts texts, elements without attributes and components. Like the real one, it leaves the DOM to whoever owns the parent. */
function mountRoot(child: VNodeChild, parent: Node, anchor: Node | null): () => void {
  if (child === null || child === undefined || typeof child === 'boolean') return () => {}
  if (Array.isArray(child)) for (const one of child) mountRoot(one, parent, anchor)
  else if (typeof child !== 'object') parent.insertBefore(document.createTextNode(String(child)), anchor)
  else {
    const { type, props, children } = child as VNode
    if (typeof type === 'function') return mountRoot(runWithHooks(type as ComponentFn, props).vnode, parent, anchor)
    const el = document.createElement(type as string)
    parent.insertBefore(el, anchor)
    mountRoot(children, el, null)
  }

  return () => {}
}

/** Mounts `<Portal {...props}>`. */
function open(props: PortalProps, mount = mountRoot) {
  const host: PortalHost = {}
  const delegate = vi.fn()
  const vnodeProps = Portal(props).props as unknown as PortalVNodeProps

  return { host, delegate, end: vnodeProps._mount(vnodeProps, mount, delegate, host) }
}

const box = () => document.body.appendChild(document.createElement('div'))

describe('a Portal in the browser', () => {
  it('puts its content behind what the target has, between two comments', () => {
    const target = box()
    target.innerHTML = '<i></i>'
    const { delegate, end } = open({ target, children: [h('b', null, 'one'), 'two'] })

    expect(target.innerHTML).toBe('<i></i><!--portal--><b>one</b>two<!--/portal-->')
    expect(delegate).toHaveBeenCalledExactlyOnceWith(target)

    end()
    expect(target.innerHTML).toBe('<i></i>')
  })

  it('goes into document.body without a target, and into what a function returns', () => {
    const first = open({ children: 'a' })
    expect(document.body.innerHTML).toBe('<!--portal-->a<!--/portal-->')
    first.end()

    const target = box()
    open({ target: () => target, children: 'b' })
    expect(target.textContent).toBe('b')
  })

  it('takes what came into its place later with it, and leaves its neighbour', () => {
    const target = box()
    const first = open({ target, children: 'a' })
    open({ target, children: 'b' })
    target.insertBefore(document.createElement('u'), target.firstChild!.nextSibling)
    expect(target.innerHTML).toBe('<!--portal--><u></u>a<!--/portal--><!--portal-->b<!--/portal-->')

    first.end()
    expect(target.innerHTML).toBe('<!--portal-->b<!--/portal-->')
  })

  it('ends the content before it leaves the page', () => {
    const target = box()
    const order: string[] = []
    const { end } = open({ target, children: 'a' }, (child, parent, anchor) => {
      mountRoot(child, parent, anchor)

      return () => order.push(target.innerHTML)
    })
    end()

    expect(order).toEqual(['<!--portal-->a<!--/portal-->'])
  })

  it('has an id namespace of its own', () => {
    const ids: string[] = []
    const Dialog: ComponentFn = () => {
      ids.push(createUniqueId(), createUniqueId())

      return null
    }
    open({ target: box(), children: h(Dialog, null) })
    open({ target: box(), children: h(Dialog, null) })

    expect(ids[0]).toMatch(/^pyreon-p\d+-1$/)
    expect(new Set(ids).size).toBe(4)
  })

  it('puts its content into the scope that a provider around it gives', () => {
    const target = box()
    runWithHooks(() => {
      provide(PortalWrapperContext, (children, into) => h('section', null, into === target ? 'in the target: ' : '', children))
      open({ target, children: 'a' })

      return null
    }, {})

    expect(target.innerHTML).toBe('<!--portal--><section>in the target: a</section><!--/portal-->')
  })

  it('tells who asks which comments its content stands between, and when it closes', () => {
    const target = box()
    const closing = vi.fn()
    const opening = vi.fn(() => closing)
    let end!: () => void
    runWithHooks(() => {
      provide(PortalListenerContext, opening)
      end = open({ target, children: 'a' }).end

      return null
    }, {})

    expect(opening).toHaveBeenCalledExactlyOnceWith(target.firstChild, target.lastChild)
    expect(closing).not.toHaveBeenCalled()
    end()
    expect(closing).toHaveBeenCalledTimes(1)
  })
})

describe('the first Portal in an element, for hydration', () => {
  it('is where the content of the element ends, whatever the page has', () => {
    const target = box()
    // A page saved from a browser: a comment that no Portal owns
    target.innerHTML = '<!--portal-->saved<!--/portal-->'
    const first = open({ target, children: 'a' })
    const second = open({ target, children: 'b' })
    const { end } = second.host
    const starts = [...target.childNodes].filter((node) => node.nodeValue === 'portal')

    expect(starts).toHaveLength(3)
    expect(end!(target)).toBe(starts[1])
    first.end()
    expect(end!(target)).toBe(starts[2])
    // Ending twice changes nothing
    first.end()
    expect(end!(target)).toBe(starts[2])
    second.end()
    expect(end!(target)).toBeNull()
    expect(end!(document.body)).toBeNull()
  })
})

describe('a Portal without a place', () => {
  it.each([null, () => null, () => undefined])('renders nothing for the target %s, and says so', (target) => {
    const { delegate, end } = open({ target: target as never, children: 'a' })
    end()

    expect(document.body.innerHTML).toBe('')
    expect(delegate).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] <Portal> received a falsy `target`, so it renders nothing\./)
  })

  it('says what it got when the target is no node', () => {
    expect(() => open({ target: '#modals' as never, children: 'a' })).toThrow()
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] <Portal> target must be a DOM node\. Received string\./)
  })
})

describe('a Portal in a page that fails to build', () => {
  it('leaves nothing in the target when its own content throws', () => {
    const target = box()
    const error = new Error('the content failed')
    const mark = _openOwnerFrame()
    let thrown: unknown
    try {
      open({ target, children: 'a' }, (child, parent, anchor) => {
        mountRoot(child, parent, anchor)
        throw error
      })
    } catch (caught) {
      thrown = caught
      _abortOwnerFrame(mark)
    }

    expect(thrown).toBe(error)
    expect(target.innerHTML).toBe('')
  })

  it('goes too when something beside it throws, and stays in a page that is done', () => {
    const target = box()
    const failed = _openOwnerFrame()
    open({ target, children: 'a' })
    _abortOwnerFrame(failed)
    expect(target.innerHTML).toBe('')

    const done = _openOwnerFrame()
    open({ target, children: 'b' })
    _closeOwnerFrame(done)
    expect(target.textContent).toBe('b')
  })
})
