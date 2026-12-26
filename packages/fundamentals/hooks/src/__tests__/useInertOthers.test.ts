import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, Portal, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'
import { useInertOthers } from '../useInertOthers'

const tick = () => new Promise<void>((r) => setTimeout(r))

const open: (() => void)[] = []

/** Mount a component that calls the hook, and shows `children`. Returns what removes it. */
function use(...args: [...Parameters<typeof useInertOthers>]): () => void {
  return render(() => useInertOthers(...args))
}

function render(setup: () => void, children?: VNodeChild): () => void {
  const root = document.createElement('div')
  document.body.append(root)
  const unmount = mount(
    h(() => {
      setup()

      return children ?? null
    }, null),
    root,
  )
  const remove = () => {
    if (!open.includes(remove)) return
    open.splice(open.indexOf(remove), 1)
    unmount()
    root.remove()
  }
  open.push(remove)

  return remove
}
const unmountAll = () => {
  for (const remove of [...open]) remove()
}

/** The elements that are disabled, by id. */
const disabled = () => [...document.querySelectorAll('[inert]')].map((el) => el.id).filter(Boolean)

const add = (html: string, to: Element = document.body): HTMLElement => {
  to.insertAdjacentHTML('beforeend', html)

  return to.lastElementChild as HTMLElement
}

describe('useInertOthers', () => {
  let sibling: HTMLDivElement
  let wrap: HTMLDivElement
  let innerSibling: HTMLDivElement
  let target: HTMLDivElement

  beforeEach(() => {
    // body > [sibling, wrap > [innerSibling, target]]
    sibling = document.createElement('div')
    sibling.id = 'sibling'
    wrap = document.createElement('div')
    wrap.id = 'wrap'
    innerSibling = document.createElement('div')
    innerSibling.id = 'inner-sibling'
    target = document.createElement('div')
    target.id = 'target'
    wrap.append(innerSibling, target)
    document.body.append(sibling, wrap)
  })

  afterEach(() => {
    unmountAll()
    document.body.innerHTML = ''
  })

  it('inerts sibling subtrees at every level up to body, not the ancestor chain', () => {
    use(() => target)

    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(innerSibling.hasAttribute('inert')).toBe(true)
    // The ancestor chain + the element itself stay interactive.
    expect(wrap.hasAttribute('inert')).toBe(false)
    expect(target.hasAttribute('inert')).toBe(false)
  })

  it('restores on unmount', () => {
    use(() => target)
    expect(sibling.hasAttribute('inert')).toBe(true)

    unmountAll()
    expect(sibling.hasAttribute('inert')).toBe(false)
    expect(innerSibling.hasAttribute('inert')).toBe(false)
  })

  it('preserves an element that was ALREADY inert before application', () => {
    sibling.setAttribute('inert', '')
    use(() => target)
    expect(sibling.hasAttribute('inert')).toBe(true)

    unmountAll()
    // Snapshot restore: it was inert before us, it stays inert after us.
    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(innerSibling.hasAttribute('inert')).toBe(false)
  })

  it('is refcount/nesting-safe for stacked overlays', () => {
    // Two body-level "modals": each inerts the other + shared background.
    const modalA = document.createElement('div')
    const modalB = document.createElement('div')
    document.body.append(modalA, modalB)

    const closeA = use(() => modalA)
    const closeB = use(() => modalB)

    // The last one opened is usable. The first one had disabled it, because it was in the page before.
    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(modalA.hasAttribute('inert')).toBe(true)
    expect(modalB.hasAttribute('inert')).toBe(false)

    // Inner (B) closes: A is released, but B's cleanup must NOT un-inert the
    // shared background the outer (A) still needs.
    closeB()
    expect(modalA.hasAttribute('inert')).toBe(false)
    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(modalB.hasAttribute('inert')).toBe(true)

    closeA()
    expect(sibling.hasAttribute('inert')).toBe(false)
    expect(modalB.hasAttribute('inert')).toBe(false)
  })

  it('the outer one closes first: the inner one keeps the page disabled', () => {
    const modalA = add('<div id="a"></div>')
    const modalB = add('<div id="b"></div>')
    const closeA = use(() => modalA)
    const closeB = use(() => modalB)
    closeA()
    expect(disabled()).toEqual(['sibling', 'wrap', 'a'])
    closeB()
    expect(disabled()).toEqual([])
  })

  it('a hook without an element changes nothing for the others', () => {
    use(() => target)
    const before = disabled()
    const close = use(() => null)
    expect(disabled()).toEqual(before)
    close()
    expect(disabled()).toEqual(before)
  })

  it('a panel inside a panel: the inner one is in use, whichever was mounted first', () => {
    const outer = add('<div id="outer"><p id="text"></p><div id="inner"></div></div>')
    const inner = outer.querySelector<HTMLElement>('#inner')!
    use(() => inner)
    const close = use(() => outer)
    expect(disabled()).toEqual(['sibling', 'wrap', 'text'])
    close()
    expect(disabled()).toEqual(['sibling', 'wrap', 'text'])
  })

  it('follows a signal-backed getter: applies on mount, releases on null', async () => {
    const el = signal<HTMLElement | null>(null)
    use(() => el())
    expect(sibling.hasAttribute('inert')).toBe(false)

    el.set(target)
    await tick()
    expect(sibling.hasAttribute('inert')).toBe(true)

    el.set(null)
    await tick()
    expect(sibling.hasAttribute('inert')).toBe(false)
  })

  it('re-applies when the element identity changes', async () => {
    const other = document.createElement('div')
    document.body.append(other)

    const el = signal<HTMLElement | null>(target)
    use(() => el())
    expect(other.hasAttribute('inert')).toBe(true)
    expect(target.hasAttribute('inert')).toBe(false)

    el.set(other)
    await tick()
    // Old application released, new one applied: target is now a sibling of
    // the chain, other is the protected element.
    expect(other.hasAttribute('inert')).toBe(false)
    expect(wrap.hasAttribute('inert')).toBe(true)
  })

  it('arms/disarms via a reactive `enabled` getter (options object)', async () => {
    const active = signal(false)
    use(() => target, { enabled: () => active() })
    expect(sibling.hasAttribute('inert')).toBe(false)

    active.set(true)
    await tick()
    expect(sibling.hasAttribute('inert')).toBe(true)

    active.set(false)
    await tick()
    expect(sibling.hasAttribute('inert')).toBe(false)
  })

  it('accepts the positional boolean / function shorthand', () => {
    use(() => target, false)
    expect(sibling.hasAttribute('inert')).toBe(false)
    unmountAll()

    use(() => target, () => true)
    expect(sibling.hasAttribute('inert')).toBe(true)
  })

  it('skips script/style/template/link/meta tags and live regions', () => {
    const script = document.createElement('script')
    const style = document.createElement('style')
    const live = document.createElement('div')
    live.setAttribute('aria-live', 'polite')
    const announcer = document.createElement('div')
    announcer.setAttribute('data-live-announcer', '')
    document.body.append(script, style, live, announcer)

    use(() => target)

    expect(script.hasAttribute('inert')).toBe(false)
    expect(style.hasAttribute('inert')).toBe(false)
    expect(live.hasAttribute('inert')).toBe(false)
    expect(announcer.hasAttribute('inert')).toBe(false)
    expect(sibling.hasAttribute('inert')).toBe(true)
  })

  it('skips non-HTMLElement siblings (SVG, text)', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.append(svg)

    use(() => target)

    expect(svg.hasAttribute('inert')).toBe(false)
    expect(sibling.hasAttribute('inert')).toBe(true)
  })

  it('no-ops for a detached element (no path to body)', () => {
    const detached = document.createElement('div')
    use(() => detached)
    expect(sibling.hasAttribute('inert')).toBe(false)
  })

  it('no-ops while the getter returns null (no `enabled` needed)', () => {
    use(() => null)
    expect(sibling.hasAttribute('inert')).toBe(false)
  })

  describe('what is added while the panel is open', () => {
    it('is disabled too, at every level, and enabled when the panel closes', async () => {
      const close = use(() => target)
      const outside = add('<div id="menu"></div>')
      const beside = add('<div id="beside"></div>', wrap)
      const own = add('<button id="own"></button>', target)
      await tick()
      expect([outside, beside, own].map((el) => el.hasAttribute('inert'))).toEqual([true, true, false])
      close()
      expect(disabled()).toEqual([])
    })

    it('an element that has gone gets its attribute back too', async () => {
      const menu = add('<div id="menu"></div>')
      use(() => target)
      menu.remove()
      await tick()
      expect(menu.hasAttribute('inert')).toBe(false)
    })

    it('an element that came with `inert` keeps it', async () => {
      const close = use(() => target)
      const own = add('<div id="own" inert></div>')
      await tick()
      close()
      expect(own.hasAttribute('inert')).toBe(true)
    })

    it('a panel that opens in a new element is in use, also when the first one looks at the page again', async () => {
      use(() => target)
      const dialog = add('<div id="dialog"></div>')
      const close = use(() => dialog)
      await tick()
      expect(disabled()).toEqual(['sibling', 'wrap'])
      close()
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'dialog'])
    })

    it('nobody looks at the page when no panel is open', async () => {
      const ended = vi.spyOn(MutationObserver.prototype, 'disconnect')
      const closeFirst = use(() => target)
      const close = use(() => wrap)
      closeFirst()
      expect(ended).not.toHaveBeenCalled()
      close()
      expect(ended).toHaveBeenCalledTimes(1)
      ended.mockRestore()
      add('<div id="later"></div>')
      await tick()
      expect(disabled()).toEqual([])
    })

    it('a panel that gets its element before it is in the page', async () => {
      const dialog = document.createElement('div')
      use(() => dialog)
      expect(disabled()).toEqual([])
      document.body.append(dialog)
      await tick()
      expect(disabled()).toEqual(['sibling', 'wrap'])
    })
  })

  describe('live regions', () => {
    it.each([
      '<div aria-live="polite"></div>',
      '<div aria-live="assertive"></div>',
      '<div role="alert"></div>',
      '<div role="status"></div>',
      '<div role="log"></div>',
      '<output></output>',
      '<div data-live-announcer></div>',
    ])('%s stays active inside another part of the page, and only it', (html) => {
      const page = add('<div id="page"><div id="before"></div><section><p id="near"></p></section><div id="after"></div></div>')
      const region = add(html, page.querySelector('section')!)
      const close = use(() => target)
      expect(region.closest('[inert]')).toBeNull()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'before', 'near', 'after'])
      close()
      expect(disabled()).toEqual([])
    })

    it('one that is added later is heard, and the page is as before when it has gone', async () => {
      const page = add('<div id="page"><p id="text"></p><div id="toasts"></div></div>')
      use(() => target)
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'page'])
      const toast = add('<div role="status"><button>Undo</button></div>', page.querySelector('#toasts')!)
      await tick()
      expect(toast.closest('[inert]')).toBeNull()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'text'])
      toast.remove()
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'page'])
    })

    it('aria-live="off" is none', () => {
      add('<div id="clock" aria-live="off"></div>')
      use(() => target)
      expect(disabled()).toContain('clock')
    })
  })

  describe('the popup of another library', () => {
    const calendar = '<div id="calendar" class="picker"><button>24</button></div>'
    let warn: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      target.innerHTML = '<input>'
      target.querySelector('input')!.focus()
    })
    afterEach(() => warn.mockRestore())

    it('stays active with `keep`, added later or there before', async () => {
      const before = add('<div id="before" class="menu"></div>')
      use(() => target, { keep: '.picker, .menu' })
      const later = add(calendar)
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling'])
      expect(warn).not.toHaveBeenCalled()
      before.remove()
      later.remove()
    })

    it('stays active in an element of the page, whose other children do not', async () => {
      use(() => target, { keep: '.picker' })
      add('<p id="text"></p>', sibling)
      add(calendar, sibling)
      await tick()
      expect(disabled()).toEqual(['text', 'inner-sibling'])
    })

    it('belongs to the panel that names it, not to one that opens after it', async () => {
      use(() => target, { keep: '.picker' })
      const picker = add(calendar)
      const question = add('<div id="question"></div>')
      const close = use(() => question)
      expect(disabled()).toContain('calendar')
      close()
      expect(disabled()).not.toContain('calendar')
      picker.remove()
      question.remove()
    })

    it('is named once in development when it is disabled while the focus is in the panel', async () => {
      use(() => target)
      // The focus is elsewhere, so the panel did not open it.
      ;(document.activeElement as HTMLElement).blur()
      const other = add('<div id="other"></div>')
      await tick()
      expect(warn).not.toHaveBeenCalled()

      target.querySelector('input')!.focus()
      const pickers = [add(calendar)]
      await tick()
      pickers.push(add(calendar))
      await tick()
      expect(disabled()).toContain('calendar')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]![0])).toMatch(/^\[Pyreon\] <div id="calendar" class="picker">.*`keep`/)
      for (const el of [other, ...pickers]) el.remove()
    })
  })

  describe('portals', () => {
    /** A menu that opens in a portal, below the component of the panel or not. */
    const menu = (id: string, isOpen: () => boolean, to?: Element) => () =>
      isOpen() ? h(Portal, { target: to }, h('div', { id }), h('div', { id: `${id}-2` })) : null

    it('those of the panel stay active, those of the rest of the page do not', async () => {
      const isOpen = signal(false)
      render(() => {}, menu('other', isOpen))
      const close = render(() => useInertOthers(() => target), menu('own', isOpen))
      isOpen.set(true)
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'other', 'other-2'])
      isOpen.set(false)
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling'])
      close()
      expect(disabled()).toEqual([])
    })

    it('also when the content goes into an element of the page', async () => {
      const layer = add('<div id="layer"><p id="in-layer"></p></div>')
      const isOpen = signal(false)
      render(() => useInertOthers(() => target), menu('own', isOpen, layer))
      expect(disabled()).toContain('layer')
      isOpen.set(true)
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling', 'in-layer'])
    })

    it('one that has closed is not kept', async () => {
      const isOpen = signal(true)
      render(() => useInertOthers(() => target), menu('own', isOpen))
      const mark = new WeakRef(document.querySelector('#own')!.previousSibling!)
      expect(mark.deref()?.nodeValue).toBe('portal')
      isOpen.set(false)
      await tick()
      globalThis.gc!()
      expect(mark.deref()).toBeUndefined()
    })

    it('also below another component that calls the hook', async () => {
      const isOpen = signal(false)
      const Inner = () => {
        useInertOthers(() => null)

        return menu('own', isOpen)
      }
      render(() => useInertOthers(() => target), h(Inner, null))
      isOpen.set(true)
      await tick()
      expect(disabled()).toEqual(['sibling', 'inner-sibling'])
    })
  })
})
