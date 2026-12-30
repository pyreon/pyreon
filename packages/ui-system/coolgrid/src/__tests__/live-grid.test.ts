/**
 * The grid values follow their props: those of the component itself, and those
 * it takes from the `Row` and the `Container` above it. Each case changes one
 * prop on a mounted grid and compares all three elements with a grid that was
 * built with the new value.
 */
import { _rp, h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { PyreonUI } from '@pyreon/ui-core'
import { enrichTheme } from '@pyreon/unistyle'
import { afterEach, describe, expect, it } from 'vitest'
import { Col, Container, Row } from '../index'

type Props = Record<string, unknown>
type Name = 'container' | 'row' | 'col'

const cleanups: (() => void)[] = []
const theme = enrichTheme({} as never)

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const render = (grid: VNodeChild, root = document.createElement('div')): HTMLElement => {
  cleanups.push(mount(h(PyreonUI as never, { theme }, grid), root))

  return root
}

/** A grid of one container, one row and one column, with props for each. */
const grid = ({ container, row, col }: Partial<Record<Name, Props>>): VNodeChild =>
  h(Container as never, container as never, h(Row as never, row as never, h(Col as never, col as never, 'text')))

const elements = (root: HTMLElement): Element[] => [...root.querySelectorAll('[data-coolgrid]')]
const looks = (root: HTMLElement): string[] => elements(root).map((el) => el.className)

/** What the grid looks like when the prop has this value from the start. */
const built = (name: Name, prop: string, value: unknown, rest: Partial<Record<Name, Props>> = {}): string[] =>
  looks(render(grid({ ...rest, [name]: { ...rest[name], [prop]: value } })))

const sized = { col: { size: 6 } }
const spaced = { row: { gap: 8, gutter: 8 }, col: { size: 6 } }

/** [component, prop, first value, second value, the elements that change, the other props] */
const CASES: [Name, string, unknown, unknown, Name[], Partial<Record<Name, Props>>?][] = [
  ['col', 'size', 6, 12, ['col']],
  ['col', 'size', [12, 6], [6, 3], ['col']],
  ['col', 'size', 6, 0, ['col']],
  ['col', 'columns', 12, 6, ['col'], sized],
  ['col', 'gap', 8, 24, ['col'], sized],
  ['col', 'padding', 8, 24, ['col']],
  ['col', 'css', 'color: red;', 'color: blue;', ['col']],
  ['row', 'gap', 8, 24, ['row', 'col'], sized],
  ['row', 'gutter', 8, 24, ['row'], { row: { gap: 8 } }],
  ['row', 'contentAlignX', 'left', 'center', ['row']],
  ['row', 'css', 'color: red;', 'color: blue;', ['row']],
  ['row', 'columns', 12, 6, ['col'], sized],
  ['row', 'size', 6, 12, ['col']],
  ['row', 'padding', 8, 24, ['col']],
  ['row', 'colCss', 'color: red;', 'color: blue;', ['col']],
  ['container', 'width', 800, 600, ['container']],
  ['container', 'width', { xs: '100%', md: 700 }, { xs: '100%', md: 500 }, ['container']],
  ['container', 'css', 'color: red;', 'color: blue;', ['container']],
  ['container', 'gap', 8, 24, ['row', 'col'], sized],
  ['container', 'gutter', 8, 24, ['row'], { row: { gap: 8 } }],
  ['container', 'contentAlignX', 'left', 'center', ['row']],
  ['container', 'rowCss', 'color: red;', 'color: blue;', ['row']],
  ['container', 'columns', 12, 6, ['col'], sized],
  ['container', 'size', 6, 12, ['col']],
  ['container', 'padding', 8, 24, ['col']],
  ['container', 'colCss', 'color: red;', 'color: blue;', ['col']],
]

describe('a grid value that changes', () => {
  it.each(CASES)('%s %s: %j -> %j', (...[name, prop, first, second, changes, rest = {}]) => {
    const before = built(name, prop, first, rest)
    const after = built(name, prop, second, rest)
    const names: Name[] = ['container', 'row', 'col']
    expect(names.filter((_, i) => before[i] !== after[i])).toEqual(changes)

    const value = signal(first)
    const root = render(grid({ ...rest, [name]: { ...rest[name], [prop]: _rp(() => value()) } }))
    const shown = elements(root)
    expect(looks(root)).toEqual(before)
    value.set(second)
    expect(looks(root)).toEqual(after)
    value.set(first)
    expect(looks(root)).toEqual(before)
    // The same elements all the time: only their classes changed.
    expect(elements(root)).toEqual(shown)
  })

  it('takes the value of the parent while its own is undefined', () => {
    const own = signal<number | undefined>(4)
    const root = render(grid({ row: { gap: 8, size: 6 }, col: { size: _rp(() => own()) } }))
    expect(looks(root)).toEqual(built('col', 'size', 4, { row: { gap: 8, size: 6 } }))
    own.set(undefined)
    expect(looks(root)).toEqual(looks(render(grid({ row: { gap: 8, size: 6 } }))))
  })

  it('takes the count of the theme while `columns` is undefined', () => {
    const own = signal<number | undefined>(6)
    const root = render(grid({ row: { columns: _rp(() => own()) }, ...sized }))
    own.set(undefined)
    expect(looks(root)).toEqual(looks(render(grid(sized))))
  })

  it('is hidden from the elements below a component that sets its own', () => {
    const outer = signal(8)
    const root = render(grid({ container: { gap: _rp(() => outer()) }, ...spaced }))
    const before = looks(root)
    outer.set(24)
    expect(looks(root)).toEqual(before)
  })

  it('reaches a column that is mounted later', () => {
    const size = signal(6)
    const shown = signal(false)
    const root = render(
      h(Container as never, { size: _rp(() => size()) } as never, () =>
        shown() ? h(Row as never, null, h(Col as never, null, 'text')) : null,
      ),
    )
    size.set(3)
    shown.set(true)
    expect(looks(root).at(-1)).toBe(built('container', 'size', 3).at(-1))
    size.set(12)
    expect(looks(root).at(-1)).toBe(built('container', 'size', 12).at(-1))
  })
})

describe('a `width` function', () => {
  it('follows what it reads', () => {
    const wide = signal(true)
    const width = (widths: Props) => (wide() ? widths : { ...widths, md: 500 })
    const root = render(grid({ container: { width } }))
    const before = looks(root)
    wide.set(false)
    expect(looks(root)).toEqual(built('container', 'width', (widths: Props) => ({ ...widths, md: 500 })))
    wide.set(true)
    expect(looks(root)).toEqual(before)
  })
})

describe('a grid whose props do not change', () => {
  /** How many computed values a mount works out: a grid component that follows a prop has one. */
  const computeds = (row: Props, col: Props, cols: number): number => {
    const sink = globalThis as { __pyreon_count__?: ((name: string) => void) | undefined }
    let count = 0
    sink.__pyreon_count__ = (name) => {
      if (name === 'reactivity.computedRecompute') count++
    }
    const columns = Array.from({ length: cols }, () => h(Col as never, col as never, 'text'))
    render(h(Container as never, { gap: 8 } as never, h(Row as never, row as never, ...columns)))
    sink.__pyreon_count__ = undefined

    return count
  }

  it('has nothing to follow in a row or a column', () => {
    const live = _rp(() => signal(6)())
    const fixed = { size: 1, padding: 4 }
    const base = computeds({}, fixed, 0)
    expect(computeds({}, fixed, 12)).toBe(base)
    // What a live value costs: one for each component that uses it.
    expect(computeds({}, { size: live }, 12)).toBe(base + 12)
    expect(computeds({ gutter: live }, fixed, 12)).toBe(base + 1)
    expect(computeds({ columns: live }, fixed, 12)).toBe(base + 12)
    expect(computeds({ size: live }, fixed, 12)).toBe(base)
  })
})
