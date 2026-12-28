// @vitest-environment node
/**
 * Sheet eviction vs the caches ABOVE the sheet, on the SERVER.
 *
 * A long-running server inserts rules for every distinct dynamic value it
 * renders; past the bound the sheet evicts its oldest. The styled class caches
 * kept handing out the evicted names, and `markUsed` found no rule text to push
 * — so later requests shipped class names with no CSS (app-shell components,
 * rendered first and therefore oldest, were hit first).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { keyframes } from '../keyframes'
import { createSheet, sheet } from '../sheet'
import { styled } from '../styled'

const BOUND = 10_000
let fillSeq = 0
const overflowSheet = (): void => {
  for (let i = 0; i < BOUND + 10; i++)
    sheet.insert(`--ssr-evict-fill-${fillSeq++}: ${i};`, undefined, false)
}

afterEach(() => {
  sheet.reset()
})

type VNodeLike = { props: { class: string } }
type AnyComp = (props: Record<string, unknown>) => VNodeLike

describe('sheet eviction on the server — a later request still ships the rule', () => {
  it('$element class cache', () => {
    const Box = styled('div')`
      color: ${(p: { $element: { c: string } }) => p.$element.c};
    ` as unknown as AnyComp
    const bundle = { c: 'rgb(21, 22, 23)' }

    const cls = Box({ $element: bundle }).props.class
    overflowSheet()
    expect(sheet.has(cls)).toBe(false)

    sheet.resetSSRBuffer() // the next request
    expect(Box({ $element: bundle }).props.class).toBe(cls)
    expect(sheet.getStyleTag()).toContain(`.${cls}{`)
  })

  it('rocketstyle class cache', () => {
    const Btn = styled('button')`
      color: ${(p: { $rocketstyle: { c: string } }) => p.$rocketstyle.c};
    ` as unknown as AnyComp
    const rs = { c: 'rgb(24, 25, 26)' }
    const state = { pseudo: 'base' }

    const cls = Btn({ $rocketstyle: rs, $rocketstate: state }).props.class
    overflowSheet()

    sheet.resetSSRBuffer()
    expect(Btn({ $rocketstyle: rs, $rocketstate: state }).props.class).toBe(cls)
    expect(sheet.getStyleTag()).toContain(`.${cls}{`)
  })

  it('static component', () => {
    const Shell = styled('header')`
      color: rgb(27, 28, 29);
    ` as unknown as AnyComp
    // A prop takes the props path rather than the pre-built VNode; both
    // carry the same creation-time class.
    const cls = Shell({ id: 'a' }).props.class
    overflowSheet()

    sheet.resetSSRBuffer()
    expect(Shell({ id: 'a' }).props.class).toBe(cls)
    expect(sheet.getStyleTag()).toContain(`.${cls}{`)
  })

  it('module-level @keyframes is never evicted', () => {
    const fade = keyframes`from{opacity:0}to{opacity:1}`
    overflowSheet()
    sheet.resetSSRBuffer()
    expect(sheet.has(fade.name)).toBe(true)
  })
})

describe('sheet eviction on the server — the rules of styled(Base)', () => {
  const fill = (n: number): void => {
    for (let i = 0; i < n; i++) sheet.insert(`--ssr-evict-fill-${fillSeq++}: ${i};`, undefined, false)
  }
  const bundle = { top: '2px' }
  const cases: [string, (Base: AnyComp) => AnyComp, Record<string, unknown>][] = [
    ['a static component', (Base) => styled(Base as never)`top: 2px;` as unknown as AnyComp, {}],
    [
      'the $element class cache',
      (Base) => styled(Base as never)`top: ${(p: { $element: typeof bundle }) => p.$element.top};` as unknown as AnyComp,
      { $element: bundle },
    ],
    [
      'the rocketstyle class cache',
      (Base) =>
        styled(Base as never)`top: ${(p: { $rocketstyle: typeof bundle }) => p.$rocketstyle.top};` as unknown as AnyComp,
      { $rocketstyle: bundle, $rocketstate: bundle },
    ],
  ]

  it.each(cases)('%s: a later request has the rule of each level, in order', (_name, over, props) => {
    const Base = styled('i')`top: 1px;` as unknown as AnyComp
    const Same = styled('b')`top: 1px;` as unknown as AnyComp
    Base({})
    fill(2_000)
    const Outer = over(Base)
    const names = Outer(props).props.class.split(' ')
    fill(BOUND - sheet.cacheSize + 10)
    expect(names.map((name) => sheet.has(name))).toEqual([false, false])

    // Whatever the request renders first.
    for (const first of [Outer, Base, Same]) {
      sheet.resetSSRBuffer()
      first(props)
      expect(Outer(props).props.class.split(' ')).toEqual(names)
      const css = sheet.getStyleTag()
      const places = names.map((name) => css.indexOf(`.${name}{`))
      expect(places).not.toContain(-1)
      expect(places).toEqual(places.toSorted((a, b) => a - b))
    }
  })

  it('a rule that came back through a later component with the same CSS has the place of the first', () => {
    const First = styled('i')`left: 1px;` as unknown as AnyComp
    const Between = styled('i')`left: 2px;` as unknown as AnyComp
    const Same = styled('b')`left: 1px;` as unknown as AnyComp
    const cls = First({}).props.class
    overflowSheet()
    expect(sheet.has(cls)).toBe(false)

    sheet.resetSSRBuffer()
    for (const Component of [Same, Between, First]) Component({})
    expect(sheet.getStyles().match(/left: \dpx/g)).toEqual(['left: 1px', 'left: 2px'])
  })

  it('a page with more levels than the sheet has room for has all of them', () => {
    const own = createSheet({ maxCacheSize: 1 })
    const levels = [['top: 1px;'], ['top: 2px;'], ['top: 3px;']] as const
    for (let request = 0; request < 3; request++) {
      own.resetSSRBuffer()
      const names = own.insertLevels(levels)
      expect(names.split(' ').map((name) => own.has(name))).toEqual([true, true, true])
      own.markUsed(names)
      expect(own.getStyles().match(/top: \dpx/g)).toEqual(['top: 1px', 'top: 2px', 'top: 3px'])
    }
  })
})

describe('dynamic global on the server', () => {
  it('renders without holding the key (a request copies the rules into its buffer)', async () => {
    const { createGlobalStyle } = await import('../globalStyle')
    const G = createGlobalStyle`
      body { --ssr-dyn: ${(p: { theme?: { v?: number } }) => p.theme?.v ?? 1}; }
    ` as unknown as (p: Record<string, unknown>) => null
    expect(G({})).toBeNull()
    const held = (sheet as unknown as { held: Map<string, number> }).held
    expect([...held.keys()].some((k) => k.startsWith('global-'))).toBe(false)
  })
})
