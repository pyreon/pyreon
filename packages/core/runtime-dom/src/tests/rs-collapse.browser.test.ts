import { query } from '@pyreon/test-utils'
import { signal } from '@pyreon/reactivity'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { _rsCollapse, hydrateRoot, mount, onHydrationMismatch } from '../index'

// Layer 2 of the P0 rocketstyle-collapse slice, in real Chromium.
// `_rsCollapse` deliberately does NOT import @pyreon/styler (layer
// purity — runtime-dom is layer 4; the styler injection is the EMITTED
// code's job). So this suite injects CSS via a plain <style> and proves
// only what _rsCollapse owns: ONE _tpl() cloneNode whose class is
// reactively bound to the app mode (dual-emit, RFC decision 1) — a mode
// flip swaps the class on the SAME node with no remount.

describe('_rsCollapse (real browser)', () => {
  const cleanup: Array<() => void> = []
  afterEach(() => {
    for (const u of cleanup.splice(0)) u()
  })

  function injectCss(css: string): void {
    const el = document.createElement('style')
    el.textContent = css
    document.head.appendChild(el)
    cleanup.push(() => el.remove())
  }

  function mountInto(node: ReturnType<typeof _rsCollapse>): HTMLElement {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const dispose = mount(node as unknown as Parameters<typeof mount>[0], root)
    cleanup.push(() => {
      dispose()
      root.remove()
    })
    return root
  }

  it('applies the light class + static children; the class is real CSS', async () => {
    injectCss('.rsc-light{color:rgb(1,2,3)}.rsc-dark{color:rgb(9,8,7)}')
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse('<button>Save</button>', 'rsc-light', 'rsc-dark', () => isDark()),
    )
    await flush()
    const btn = root.querySelector('button')
    expect(btn).not.toBeNull()
    expect(btn?.className).toBe('rsc-light')
    expect(btn?.textContent).toBe('Save')
    expect(getComputedStyle(btn as Element).color).toBe('rgb(1, 2, 3)')
  })

  it('mode flip swaps to the dark class on the SAME node (no remount)', async () => {
    injectCss('.rsc-l2{color:rgb(10,20,30)}.rsc-d2{color:rgb(40,50,60)}')
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse('<button>X</button>', 'rsc-l2', 'rsc-d2', () => isDark()),
    )
    await flush()
    const before = query(root, 'button')
    expect(before.className).toBe('rsc-l2')

    isDark.set(true)
    await flush()
    const after = query(root, 'button')
    expect(after).toBe(before) // node identity preserved ⇒ reactive, not remount
    expect(after.className).toBe('rsc-d2')
    expect(getComputedStyle(after).color).toBe('rgb(40, 50, 60)')

    isDark.set(false)
    await flush()
    expect((query(root, 'button')).className).toBe('rsc-l2')
  })

  it('children bind runs alongside the class bind and disposes cleanly', async () => {
    injectCss('.rsc-c{color:rgb(2,2,2)}.rsc-cd{color:rgb(3,3,3)}')
    const label = signal('one')
    const isDark = signal(false)
    let childDisposed = false
    const root = mountInto(
      _rsCollapse(
        '<button><span></span></button>',
        'rsc-c',
        'rsc-cd',
        () => isDark(),
        (el) => {
          const span = query(el, 'span')
          const stop = (() => {
            // minimal reactive child without pulling the compiler in
            let raf = 0
            const tick = () => {
              span.textContent = label()
              raf = requestAnimationFrame(tick)
            }
            tick()
            return () => {
              cancelAnimationFrame(raf)
              childDisposed = true
            }
          })()
          return stop
        },
      ),
    )
    await flush()
    expect((query(root, 'span')).textContent).toBe('one')
    expect((query(root, 'button')).className).toBe('rsc-c')
    // dispose via afterEach → child cleanup must fire
    for (const u of cleanup.splice(0)) u()
    expect(childDisposed).toBe(true)
  })

  it('element-child: a baked static element subtree renders + survives mode-flip (no remount)', async () => {
    // Element-child collapse reuses _rsCollapse UNCHANGED — the only delta
    // is that `html` is a baked element SUBTREE (resolver SSR-rendered the
    // real component WITH its static child), and there is NO `bind`
    // callback (the children are static, baked into the clone). This is the
    // runtime proof that the baked subtree (a) renders as real nested
    // elements and (b) is preserved verbatim across a reactive class flip.
    injectCss('.rsc-el{color:rgb(11,11,11)}.rsc-eld{color:rgb(22,22,22)}')
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse(
        '<button data-x="1"><span class="ico">Save</span></button>',
        'rsc-el',
        'rsc-eld',
        () => isDark(),
      ),
    )
    await flush()
    const btn = query(root, 'button')
    const span = query(root, 'span.ico')
    // The nested element was baked as a REAL element (not flattened to text).
    expect(span.tagName).toBe('SPAN')
    expect(span.className).toBe('ico')
    expect(span.textContent).toBe('Save')
    expect(btn.getAttribute('data-x')).toBe('1')
    expect(btn.className).toBe('rsc-el')

    // Mode flip: root class swaps IN PLACE; the baked child subtree is
    // preserved (same span node identity ⇒ reactive, not a remount).
    isDark.set(true)
    await flush()
    expect(query(root, 'button')).toBe(btn) // root node identity preserved
    expect(query(root, 'span.ico')).toBe(span) // child node identity preserved
    expect(btn.className).toBe('rsc-eld')
    expect(span.textContent).toBe('Save')
    expect(getComputedStyle(btn).color).toBe('rgb(22, 22, 22)')

    isDark.set(false)
    await flush()
    expect(query(root, 'button').className).toBe('rsc-el')
    expect(query(root, 'span.ico').textContent).toBe('Save')
  })

  it('element-child: a RECURSIVE multi-level baked subtree renders whole', async () => {
    // Mirrors the real-corpus mixed shape (text + nested element siblings,
    // e.g. Paragraph "Press <kbd>Enter</kbd> now") + a 2-level nest. Proves
    // the cloned template carries the full subtree depth, in order.
    injectCss('.rsc-rc{color:rgb(33,33,33)}.rsc-rcd{color:rgb(44,44,44)}')
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse(
        '<button>Press <kbd>Enter</kbd> now <span class="w"><b>Hi</b></span></button>',
        'rsc-rc',
        'rsc-rcd',
        () => isDark(),
      ),
    )
    await flush()
    const btn = query(root, 'button')
    expect(query(root, 'kbd').textContent).toBe('Enter')
    // 2-level nest: <span class="w"><b>Hi</b></span>
    expect(query(root, 'span.w > b').textContent).toBe('Hi')
    // text siblings + order preserved (text before <kbd>, text after).
    expect(btn.textContent).toContain('Press')
    const kbdIdx = (btn.innerHTML).indexOf('<kbd')
    expect(btn.innerHTML.slice(0, kbdIdx)).toContain('Press')
    expect(btn.innerHTML.indexOf('now')).toBeGreaterThan(kbdIdx)
    // mode flip preserves the whole subtree on the same root node.
    isDark.set(true)
    await flush()
    expect(query(root, 'button')).toBe(btn)
    expect(query(root, 'span.w > b').textContent).toBe('Hi')
    expect(btn.className).toBe('rsc-rcd')
  })

  it('two instances of the same html share ONE parsed template, with independent reactivity', async () => {
    injectCss('.rsc-s{color:rgb(7,7,7)}.rsc-sd{color:rgb(8,8,8)}')
    const isDark = signal(false)
    const r1 = mountInto(_rsCollapse('<button>dup</button>', 'rsc-s', 'rsc-sd', () => isDark()))
    const r2 = mountInto(_rsCollapse('<button>dup</button>', 'rsc-s', 'rsc-sd', () => isDark()))
    await flush()
    const b1 = query(r1, 'button')
    const b2 = query(r2, 'button')
    expect(b1).not.toBe(b2) // distinct cloned nodes from the shared template
    expect(b1.className).toBe('rsc-s')
    expect(b2.className).toBe('rsc-s')
    isDark.set(true)
    await flush()
    expect((query(r1, 'button')).className).toBe('rsc-sd')
    expect((query(r2, 'button')).className).toBe('rsc-sd')
  })

  // The SSR→hydrate seam for the ELEMENT-CHILD shape: SSR keeps the real
  // 5-layer mount; the CLIENT graph collapses to `_rsCollapse`, a template
  // that is built where it is mounted. Under hydrateRoot that place is the
  // server's own element, so the template binds to it when both agree, and
  // replaces it when what is baked in differs.
  describe('hydrates the markup of the server', () => {
    const TEMPLATE = '<button data-x="1"><span class="ico">Save</span></button>'

    /** Hydrate `inside` in a button of class `serverClass`; the app starts light. */
    async function hydrateOver(serverClass: string, inside: string) {
      injectCss('.rsc-h-l{color:rgb(5,6,7)}.rsc-h-d{color:rgb(70,80,90)}')
      const app = document.createElement('div')
      app.innerHTML = `<button data-x="1" class="${serverClass}">${inside}</button>`
      document.body.appendChild(app)
      const server = query<HTMLElement>(app, 'button')
      const serverIcon = app.querySelector('span.ico')
      const isDark = signal(false)
      const reported: unknown[] = []
      const stopListening = onHydrationMismatch(({ type, expected, actual }) =>
        reported.push({ type, expected, actual }),
      )
      const node = _rsCollapse(TEMPLATE, 'rsc-h-l', 'rsc-h-d', () => isDark())
      const unmount = hydrateRoot(app, node as unknown as Parameters<typeof hydrateRoot>[1])
      cleanup.push(() => {
        stopListening()
        unmount()
        app.remove()
      })
      // Read before a flush: the class is right as soon as hydration returns.
      const btn = query<HTMLElement>(app, 'button')
      expect(btn.className).toBe('rsc-h-l')
      expect(getComputedStyle(btn).color).toBe('rgb(5, 6, 7)')
      await flush()

      return { app, server, serverIcon, btn, isDark, reported }
    }

    /** One button with the baked inside, whose class follows the mode in place. */
    async function expectBakedAndLive({ app, btn, isDark }: Awaited<ReturnType<typeof hydrateOver>>) {
      for (const [dark, cls] of [[false, 'rsc-h-l'], [true, 'rsc-h-d'], [false, 'rsc-h-l']] as const) {
        isDark.set(dark)
        await flush()
        expect(app.querySelectorAll('button').length).toBe(1)
        expect(app.querySelector('button')).toBe(btn)
        expect(btn.className).toBe(cls)
        expect(btn.innerHTML).toBe('<span class="ico">Save</span>')
      }
    }

    it('keeps the element and its baked child, reports nothing, follows the mode', async () => {
      const t = await hydrateOver('rsc-h-l', '<span class="ico">Save</span>')
      expect(t.btn).toBe(t.server)
      expect(t.app.querySelector('span.ico')).toBe(t.serverIcon)
      expect(t.reported).toEqual([])
      await expectBakedAndLive(t)
    })

    it('keeps the element when the server rendered the other mode, with the class of this one', async () => {
      const t = await hydrateOver('rsc-h-d', '<span class="ico">Save</span>')
      expect(t.btn).toBe(t.server)
      expect(t.app.querySelector('span.ico')).toBe(t.serverIcon)
      expect(t.reported).toEqual([])
      await expectBakedAndLive(t)
    })

    it.each([
      ['another text', '<span class="ico">Old</span>', { type: 'text', expected: 'Save', actual: 'Old' }],
      ['no child', '', { type: 'tag', expected: 'span', actual: 'null' }],
      ['another element', '<b class="ico">Save</b>', { type: 'tag', expected: 'span', actual: 'b' }],
      [
        'one child too many',
        '<span class="ico">Save</span><i>more</i>',
        { type: 'tag', expected: 'null', actual: 'i' },
      ],
    ])('shows the baked inside when the server sent %s, and reports it once', async (_, inside, mismatch) => {
      const t = await hydrateOver('rsc-h-l', inside)
      expect(t.reported).toEqual([mismatch])
      await expectBakedAndLive(t)
    })
  })

  it('element-child: a baked subtree of ANY depth collapses to ONE _tpl cloneNode (perf signature: mountChild == 1)', async () => {
    // The element-child perf contract: the WHOLE subtree (root + every
    // nested child element + text) bakes into ONE `_tpl` template, so a
    // mount fires exactly ONE `runtime.mountChild` regardless of subtree
    // depth — vs the real 5-layer rocketstyle mount which fires one per
    // wrapper layer PLUS one per child element. Counters fire under
    // vitest's Vite DEV mode; a manual sink avoids a perf-harness dep
    // (the runtime emits via the zero-coupling globalThis hook).
    type Sink = ((name: string, n?: number) => void) | undefined
    const g = globalThis as { __pyreon_count__?: Sink }
    const prev = g.__pyreon_count__
    const counts: Record<string, number> = {}
    g.__pyreon_count__ = (name: string, n = 1) => {
      counts[name] = (counts[name] ?? 0) + n
    }
    const root = document.createElement('div')
    document.body.appendChild(root)
    let dispose: (() => void) | undefined
    try {
      const isDark = signal(false)
      // A deliberately DEEP subtree: root + text + <kbd> + a 2-level
      // <span><b>…</b></span>. If the bake were per-element, mountChild
      // would scale with depth; the contract is ONE.
      dispose = mount(
        _rsCollapse(
          '<button>Press <kbd>Enter</kbd> <span class="w"><b>Hi</b></span></button>',
          'rsc-sig-l',
          'rsc-sig-d',
          () => isDark(),
        ) as unknown as Parameters<typeof mount>[0],
        root,
      )
      await flush()
    } finally {
      g.__pyreon_count__ = prev
    }
    // Sanity: the deep subtree rendered whole.
    expect(root.querySelector('kbd')?.textContent).toBe('Enter')
    expect(root.querySelector('span.w > b')?.textContent).toBe('Hi')
    // Perf signature: ONE cloneNode, ONE mountChild for the entire subtree.
    expect(counts['runtime.tpl'] ?? 0).toBeGreaterThanOrEqual(1)
    expect(counts['runtime.mountChild'] ?? 0).toBe(1)
    dispose?.()
    root.remove()
    await flush()
  })
})

describe('_rsCollapse — single-class fast path (cssVariables mode)', () => {
  const cleanup: Array<() => void> = []
  afterEach(() => {
    for (const u of cleanup.splice(0)) u()
  })

  function mountInto(node: ReturnType<typeof _rsCollapse>): HTMLElement {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const dispose = mount(() => node as never, root)
    cleanup.push(() => {
      dispose()
      root.remove()
    })
    return root
  }

  it('identical light/dark class skips the mode binding entirely (zero subscription)', async () => {
    // Under cssVariables the collapse resolver's light/dark renders produce
    // the SAME class — mode lives in the cascade, not the className. The
    // fast path must not subscribe to the mode accessor at all.
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse('<button class="X">Save</button>', 'same-cls', 'same-cls', () => isDark()),
    )
    await flush()
    const btn = query<HTMLButtonElement>(root, 'button')
    expect(btn.className).toBe('same-cls')

    // ZERO subscribers on the mode signal — the binding was never created.
    const internals = isDark as unknown as {
      _d1: unknown
      _d: Set<unknown> | null
      _s1: unknown
      _s: Set<unknown> | null
    }
    expect(internals._d1 ?? null).toBeNull()
    expect(internals._d?.size ?? 0).toBe(0)
    // Tracking subscribers are two-tier — the sole one lives in `_s1`, so a
    // Set-only assertion would pass while a live subscriber remained.
    expect((internals._s1 != null ? 1 : 0) + (internals._s?.size ?? 0)).toBe(0)

    // flipping the mode is a no-op for the class (the cascade handles
    // visuals in var mode) — and crucially throws nothing
    isDark.set(true)
    await flush()
    expect(btn.className).toBe('same-cls')
  })

  it('distinct classes keep the reactive dual-class binding (control)', async () => {
    const isDark = signal(false)
    const root = mountInto(
      _rsCollapse('<button class="X">Save</button>', 'light-cls', 'dark-cls', () => isDark()),
    )
    await flush()
    const btn = query<HTMLButtonElement>(root, 'button')
    expect(btn.className).toBe('light-cls')
    isDark.set(true)
    await flush()
    expect(btn.className).toBe('dark-cls')
  })
})
