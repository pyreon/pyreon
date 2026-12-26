/**
 * Sheet eviction vs the caches ABOVE the sheet (client, happy-dom).
 *
 * The sheet bounds itself by evicting its oldest rules. Several layers hand a
 * class name out WITHOUT calling `sheet.insert()` — styled's rocketstyle
 * `classCache`, its `$element` `elClassCache`, the static component's
 * creation-time class, CPSE's shape cache — and `@keyframes` / static globals
 * are inserted once at module evaluation. Each of those used to keep handing
 * out a name whose rule had been evicted, so an element rendered unstyled.
 *
 * The contract these tests lock:
 *  - an upper cache revalidates its name against the sheet (`isLive`) and
 *    re-inserts an evicted rule on its next hit;
 *  - the sheet never evicts a class an element in the document still carries,
 *    nor a definition-owned key (keyframes, static global), nor a dynamic
 *    global while it is mounted.
 *
 * Fills the REAL singleton sheet past its real bound (10,000 rules).
 */
import { h } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGlobalStyle } from '../globalStyle'
import { keyframes } from '../keyframes'
import { createSheet, sheet } from '../sheet'
import { styled } from '../styled'
import { TestThemeProvider } from './index'

const BOUND = 10_000
let fillSeq = 0
/** Insert enough unique rules to evict the oldest batch, then let the deferred client pass run. */
const overflowSheet = async (): Promise<void> => {
  for (let i = 0; i < BOUND + 10; i++) sheet.insert(`--evict-fill-${fillSeq++}: ${i};`)
  await Promise.resolve()
}

/** Text of every live CSS rule in the singleton's `<style>` tag. */
const liveCss = (): string => {
  const tag = query<HTMLStyleElement>(document, 'style[data-pyreon-styler]')
  return Array.from(tag.sheet!.cssRules, (r) => r.cssText).join('\n')
}

let cleanups: (() => void)[] = []
const render = (vnode: ReturnType<typeof h>): { el: HTMLElement; unmount: () => void } => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const dispose = mount(vnode, root)
  let done = false
  const unmount = () => {
    if (done) return
    done = true
    dispose()
    root.remove()
  }
  cleanups.push(unmount)
  return { el: root.firstElementChild as HTMLElement, unmount }
}

afterEach(() => {
  for (const c of cleanups) c()
  cleanups = []
  sheet.clearAll()
})

type AnyComp = (props: Record<string, unknown>) => ReturnType<typeof h>

describe('sheet eviction — upper caches revalidate (no dangling class names)', () => {
  it('$element class cache: a remount after eviction gets a live rule', async () => {
    const Box = styled('div')`
      color: ${(p: { $element: { c: string } }) => p.$element.c};
    ` as unknown as AnyComp
    const bundle = { c: 'rgb(1, 2, 3)' }

    const first = render(h(Box as never, { $element: bundle }))
    const cls = first.el.className
    first.unmount()

    await overflowSheet()
    expect(sheet.has(cls)).toBe(false) // evicted: no element carried it

    const second = render(h(Box as never, { $element: bundle }))
    expect(second.el.className).toBe(cls)
    expect(sheet.has(cls)).toBe(true)
    expect(liveCss()).toContain(`.${cls}`)
  })

  it('rocketstyle class cache: a remount after eviction gets a live rule', async () => {
    const Btn = styled('button')`
      color: ${(p: { $rocketstyle: { c: string } }) => p.$rocketstyle.c};
    ` as unknown as AnyComp
    const rs = { c: 'rgb(4, 5, 6)' }
    const state = { pseudo: 'base' }

    const first = render(h(Btn as never, { $rocketstyle: rs, $rocketstate: state }))
    const cls = first.el.className
    first.unmount()

    await overflowSheet()
    expect(sheet.has(cls)).toBe(false)

    const second = render(h(Btn as never, { $rocketstyle: rs, $rocketstate: state }))
    expect(second.el.className).toBe(cls)
    expect(liveCss()).toContain(`.${cls}`)
  })

  it('static component: its creation-time class is re-inserted after eviction', async () => {
    const Static = styled('div')`
      color: rgb(7, 8, 9);
    ` as unknown as AnyComp

    const first = render(h(Static as never, {}))
    const cls = first.el.className
    first.unmount()

    await overflowSheet()
    expect(sheet.has(cls)).toBe(false)

    const second = render(h(Static as never, {}))
    expect(second.el.className).toBe(cls)
    expect(liveCss()).toContain(`.${cls}`)
  })
})

describe('sheet eviction — keys still in use are never evicted', () => {
  it('a class carried by a MOUNTED element survives eviction', async () => {
    const Box = styled('div')`
      color: ${(p: { $element: { c: string } }) => p.$element.c};
    ` as unknown as AnyComp
    const mounted = render(h(Box as never, { $element: { c: 'rgb(10, 11, 12)' } }))
    const cls = mounted.el.className

    await overflowSheet()

    expect(sheet.has(cls)).toBe(true)
    expect(liveCss()).toContain(`.${cls}`)
  })

  it('the page is searched for classes for a new rule only', async () => {
    const own = createSheet({ maxCacheSize: 10 })
    const levels = (n: number) => [[`top: ${n}px;`], [`left: ${n}px;`]] as const
    const used = Array.from({ length: 6 }, (_, n) => own.insertLevels(levels(n)))
    const { unmount } = render(h('p', null, ...used.map((name) => h('i', { class: name }))))
    await Promise.resolve()
    const search = vi.spyOn(document, 'querySelectorAll')
    const searches = async (n: number) => {
      search.mockClear()
      own.insertLevels(levels(n))
      await Promise.resolve()

      return search.mock.calls.length
    }
    // More rules are in use than the sheet keeps, so none can go.
    expect([own.cacheSize, await searches(0), await searches(6)]).toEqual([12, 0, 1])
    search.mockRestore()
    unmount()
  })

  it('a module-level @keyframes survives eviction', async () => {
    const spin = keyframes`from{opacity:0}to{opacity:1}`
    await overflowSheet()
    expect(sheet.has(spin.name)).toBe(true)
    expect(liveCss()).toContain(spin.name)
  })

  it('a static global survives eviction', async () => {
    const StaticGlobal = createGlobalStyle`
      body { --static-global-marker: 1; }
    `
    expect(typeof StaticGlobal).toBe('function') // inserted at creation, no mount needed
    await overflowSheet()
    expect(liveCss()).toContain('--static-global-marker')
  })

  it('a dynamic global is held while mounted and evictable once unmounted', async () => {
    const Global = createGlobalStyle`
      body { --dyn-global-marker: ${(p: { theme?: { m?: number } }) => p.theme?.m ?? 0}; }
    ` as unknown as AnyComp
    const mounted = render(h(TestThemeProvider as never, { theme: { m: 42 } }, h(Global as never, {})))

    await overflowSheet()
    expect(liveCss()).toContain('--dyn-global-marker: 42')

    mounted.unmount()
    await overflowSheet()
    expect(liveCss()).not.toContain('--dyn-global-marker: 42')
  })
})

describe('sheet eviction — the rules of styled(Base)', () => {
  type Props = Record<string, unknown>
  /** So many rules that the ones behind them are not among the oldest that go. */
  const APART = 2_000
  const fill = (n: number): void => {
    for (let i = 0; i < n; i++) sheet.insert(`--evict-fill-${fillSeq++}: ${i};`)
  }
  const dropOldest = async (): Promise<void> => {
    fill(BOUND - sheet.cacheSize + 10)
    await Promise.resolve()
  }
  const places = (el: Element): number[] => el.className.split(' ').map((name) => liveCss().indexOf(`.${name} {`))
  const inOrder = (at: number[]): boolean => at.every((place, i) => place > (at[i - 1] ?? -1))

  // One for each cache above the sheet that keeps the classes of all levels.
  const bundle = { top: '2px' }
  const cases: [string, (Base: AnyComp) => AnyComp, Props][] = [
    ['a static component', (Base) => styled(Base)`top: 2px;` as unknown as AnyComp, {}],
    [
      'the $element class cache',
      (Base) => styled(Base)`top: ${(p: { $element: typeof bundle }) => p.$element.top};` as unknown as AnyComp,
      { $element: bundle },
    ],
    [
      'the rocketstyle class cache',
      (Base) => styled(Base)`top: ${(p: { $rocketstyle: typeof bundle }) => p.$rocketstyle.top};` as unknown as AnyComp,
      { $rocketstyle: bundle, $rocketstate: bundle },
    ],
  ]

  it.each(cases)('%s: the outer rule goes with the one of `Base`, and comes back behind it', async (_name, over, props) => {
    const Base = styled('i')`top: 1px;` as unknown as AnyComp
    const base = render(h(Base as never, null))
    const [name = ''] = base.el.classList
    base.unmount()
    fill(APART)
    const Outer = over(Base)
    const first = render(h(Outer as never, props))
    const classes = first.el.className
    expect([classes.split(' ').length, inOrder(places(first.el))]).toEqual([2, true])
    first.unmount()

    const later = sheet.insert('left: 1px;')
    await dropOldest()
    expect([...classes.split(' '), later].map((one) => sheet.has(one))).toEqual([false, false, true])

    // `Base` alone has its rule back first, as the last one of the sheet.
    render(h(Base as never, null))
    expect(sheet.has(name)).toBe(true)
    const second = render(h(Outer as never, props))
    expect(second.el.className).toBe(classes)
    expect(places(second.el)).not.toContain(-1)
    expect(inOrder(places(second.el))).toBe(true)
  })

  it('every level above the dropped one goes and comes back, once', async () => {
    const Base = styled('i')`top: 1px;` as unknown as AnyComp
    fill(APART)
    const Middle = styled(Base)`top: 2px;` as unknown as AnyComp
    const Outer = styled(Middle)`top: ${(p: { lang: string }) => p.lang};` as unknown as AnyComp
    const first = render(h(Outer as never, { lang: '3px' }))
    const classes = first.el.className
    first.unmount()
    await dropOldest()
    expect(classes.split(' ').map((one) => sheet.has(one))).toEqual([false, false, false])

    const second = render(h(Outer as never, { lang: '3px' }))
    expect([second.el.className, inOrder(places(second.el))]).toEqual([classes, true])
    for (const name of classes.split(' ')) expect(liveCss().split(`.${name} {`)).toHaveLength(2)
  })

  it('an element on the page keeps the rules of every level at their place', async () => {
    const Base = styled('i')`top: 1px;` as unknown as AnyComp
    fill(APART)
    const { el } = render(h(styled(Base)`top: 2px;` as never, null))
    await dropOldest()
    expect(el.className.split(' ').map((one) => sheet.has(one))).toEqual([true, true])
    expect(inOrder(places(el))).toBe(true)
  })
})
