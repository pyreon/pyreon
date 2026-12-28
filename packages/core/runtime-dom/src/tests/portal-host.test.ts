/**
 * What `<Portal>` puts into the hydration walk, and when (#5434): `portalHost.end` is empty until the first Portal
 * mounts, so an app without one bundles no Portal code.
 */
import * as core from '@pyreon/core'
import { _createVNode, PortalSymbol, type PortalWrapper, PortalWrapperContext } from '@pyreon/core/internal'
import * as reactivity from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { portalHost } from '../portal-targets'

const { h, Portal } = core
const settle = () => new Promise((r) => setTimeout(r, 5))
const modals = () => document.getElementById('modals')

/** A lazy component and the function that delivers it. */
function part(): { Late: core.ComponentFn; land: (render: core.ComponentFn) => void } {
  let deliver: (m: { default: core.ComponentFn }) => void = () => {}
  const Late = core.lazy(() => new Promise<{ default: core.ComponentFn }>((r) => (deliver = r)))

  return { Late: Late as unknown as core.ComponentFn, land: (render) => deliver({ default: render }) }
}

beforeEach(() => {
  delete portalHost.end
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('the Portal host of the hydration walk', () => {
  it('is empty when the modules have loaded, and after a page without a Portal', async () => {
    vi.resetModules()
    const fresh = await import('../portal-targets')
    const freshCore = await import('@pyreon/core')
    const freshDom = await import('../index')
    expect(fresh.portalHost.end).toBeUndefined()
    document.body.innerHTML = '<main><i>a</i></main>'
    freshDom.hydrateRoot(document.body, freshCore.h('main', null, freshCore.h('i', null, 'a')))()
    expect(fresh.portalHost.end).toBeUndefined()
    freshDom.mount(freshCore.h(freshCore.Portal, null, 'x'), document.body)()
    expect(fresh.portalHost.end).toBeTypeOf('function')
  })

  it('stays empty when the server renders a Portal', async () => {
    expect(await renderToString(h('main', null, h(Portal, { target: modals }, 'x')))).toBe('<main></main>')
    expect(portalHost.end).toBeUndefined()
  })

  it("takes the page's first Portal from a part that loads after the walk has passed the target", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const opener = part()
    const inTarget = part()
    document.body.innerHTML =
      '<div id="modals"><i>own</i><!--$--><b>server</b><!--/$--></div><p>text</p><main><!--$--><u>late</u><!--/$--></main>'
    const own = document.querySelector('#modals i')
    const server = document.querySelector('#modals b')
    const word = reactivity.signal('text')
    const dispose = dom.hydrateRoot(
      document.body,
      h(
        core.Fragment,
        null,
        h('div', { id: 'modals' }, h('i', null, 'own'), h(inTarget.Late, null)),
        h('p', null, () => word()),
        h('main', null, h(opener.Late, null)),
      ),
    )
    expect(portalHost.end).toBeUndefined()

    opener.land(() => h(core.Fragment, null, h('u', null, 'late'), h(Portal, { target: modals }, h('s', null, ' in portal'))))
    await settle()
    expect(portalHost.end).toBeTypeOf('function')
    const content = document.querySelector('#modals s')
    expect(modals()?.textContent).toBe('ownserver in portal')

    // The target still has a part to hydrate: that walk meets the Portal and stops before it.
    inTarget.land(() => h('b', null, 'server'))
    await settle()
    expect(modals()?.textContent).toBe('ownserver in portal')
    expect([document.querySelector('#modals i'), document.querySelector('#modals b'), document.querySelector('#modals s')]).toEqual([own, server, content])
    word.set('new')
    expect(document.querySelector('p')?.textContent).toBe('new')
    expect(warn).not.toHaveBeenCalled()
    dispose()
    expect(document.querySelector('#modals s')).toBeNull()
  })
})

describe('a Portal that opens in the element it stands in, while that element is hydrated', () => {
  const Word: core.ComponentFn<{ word: string }> = (props) => props.word
  const PAGES: [name: string, last: (word: string) => core.VNodeChild, server: string, text: string][] = [
    ['a space', () => ' ', '', 'own open'],
    ['a text the server did not have', (word) => h(Word, { word }), 'one', 'ownoneopen'],
  ]

  it.each(PAGES)('what stands last in the element stays in front of it, once: %s', async (_name, last, word, text) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = (value: string) =>
      h('div', { id: 'modals' }, h(Portal, { target: () => modals() }, h('s', null, 'open')), h('i', null, 'own'), last(value))
    document.body.innerHTML = await renderToString(page(''))
    const own = document.querySelector('i')
    const dispose = dom.hydrateRoot(document.body, page(word))
    expect(modals()?.textContent).toBe(text)
    expect(document.querySelector('i')).toBe(own)
    dispose()
  })
})

describe('a page that is a function, in a container that already has a live Portal', () => {
  const PAGES: [name: string, page: () => core.VNodeChildAtom, server: string, text: string][] = [
    ['text that the server sent', () => 'text', 'text', 'text'],
    ['a server that sent nothing', () => 'text', '', 'text'],
    ['elements', () => h(core.Fragment, null, h('i', null, 'a'), h('b', null, 'b')), '<i>a</i><b>b</b>', 'ab'],
    ['an element the server did not send', () => h('i', null, 'a'), '', 'a'],
  ]

  it.each(PAGES)('stays in front of it: %s', async (_name, page, server, text) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const on = reactivity.signal(true)
    const root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = server
    const close = dom.mount(h(Portal, { target: root }, h('s', null, 'open')), document.createElement('div'))
    const content = root.querySelector('s')
    const dispose = dom.hydrateRoot(root, () => (on() ? page() : h('u', null, 'off')))
    await settle()
    expect(root.textContent).toBe(`${text}open`)
    on.set(false)
    expect(root.textContent).toBe('offopen')
    expect(root.querySelector('s')).toBe(content)
    dispose()
    close()
    expect(root.textContent).toBe('')
  })
})

describe('a vnode of the Portal type built by hand', () => {
  const byHand = () => _createVNode(PortalSymbol, { target: document.body, children: 'x' }, [], null)

  it.each(['mount', 'hydrateRoot'] as const)('renders nothing, and development says to use <Portal>: %s', (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const root = document.createElement('div')
    const dispose = how === 'mount' ? dom.mount(byHand(), root) : dom.hydrateRoot(root, byHand())
    expect(warn.mock.calls.flat().join()).toMatch(/^\[Pyreon\].*Use `<Portal>`/)
    expect(document.body.textContent + root.innerHTML).toBe('')
    dispose()
  })

  it('does not throw in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const root = document.createElement('div')
    dom.mount(byHand(), root)()
    expect(root.innerHTML).toBe('')
  })

  it('is not offered by the public entry', () => {
    expect('PortalSymbol' in core).toBe(false)
  })
})

describe('the wrapper a provider gives to the Portals below it (#5426)', () => {
  const wrapper = vi.fn<PortalWrapper>((children, target) =>
    h('section', { 'data-into': target instanceof Element ? target.id : 'shadow root' }, children),
  )
  const Provider = (props: { children?: core.VNodeChild }) => {
    core.provide(PortalWrapperContext, wrapper)

    return props.children ?? null
  }
  const page = (target?: core.PortalProps['target']) => h(Provider, null, h('main', null, h(Portal, { target }, h('s', null, core.createUniqueId))))

  beforeEach(() => {
    wrapper.mockClear()
    document.body.innerHTML = '<div id="modals"></div><div id="root"></div>'
  })

  it('is content of the Portal: it gets the resolved target and leaves with the Portal', () => {
    const dispose = dom.mount(page(modals), document.getElementById('root') as Element)
    expect(modals()?.innerHTML).toMatch(/^<!--portal--><section data-into="modals"><s>pyreon-p\d+-1<\/s><\/section><!--\/portal-->$/)
    dispose()
    expect(modals()?.innerHTML).toBe('')
  })

  it('works without a target, and is not called for a target that is missing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const root = document.getElementById('root') as Element
    const dispose = dom.mount(page(), root)
    expect(document.querySelector('body > section > s')).not.toBeNull()
    dispose()
    wrapper.mockClear()
    dom.mount(page(() => null), root)()
    expect(wrapper).not.toHaveBeenCalled()
  })

  it('does not run on the server, and hydration mounts it', async () => {
    const html = await renderToString(page(modals))
    expect(html).toBe('<main></main>')
    expect(wrapper).not.toHaveBeenCalled()
    const root = document.getElementById('root') as Element
    root.innerHTML = html
    const main = root.firstElementChild
    const dispose = dom.hydrateRoot(root, page(modals))
    expect(root.firstElementChild).toBe(main)
    expect(modals()?.querySelector('section > s')).not.toBeNull()
    dispose()
    expect(modals()?.innerHTML).toBe('')
  })
})
