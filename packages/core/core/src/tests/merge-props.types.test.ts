/** Compile-time tests: what `mergeProps` takes, and the type of what it returns. */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { mergeProps } from '../props'

interface Row {
  id: number
}

/** An interface: it has no index signature, so `Record<string, unknown>` refuses it. */
interface TagProps {
  label: string
  size?: 'sm' | 'md'
  rows?: Row[]
  pair?: [number, number]
  open?: boolean
  onClick?: (e: MouseEvent) => void
}

const props = { label: 'x' } as TagProps

describe('mergeProps with defaults', () => {
  it('takes props that are an interface, and a default is always there', () => {
    const merged = mergeProps(
      { size: 'md', rows: [], pair: [1, 2], open: false, onClick: () => {}, tone: 'dark' },
      props,
    )

    expectTypeOf(merged.label).toEqualTypeOf<string>()
    expectTypeOf(merged.size).toEqualTypeOf<'sm' | 'md'>()
    expectTypeOf(merged.rows).toEqualTypeOf<Row[]>()
    expectTypeOf(merged.pair).toEqualTypeOf<[number, number]>()
    expectTypeOf(merged.open).toEqualTypeOf<boolean>()
    expectTypeOf(merged.onClick).toEqualTypeOf<(e: MouseEvent) => void>()
    expectTypeOf(merged.tone).toExtend<string>()
    expect(merged.size).toBe('md')
    // @ts-expect-error no source has it
    void merged.nothing
  })

  it('adds the type of a default that is no value of the prop', () => {
    const merged = mergeProps({ size: null }, props)

    expectTypeOf(merged.size).toEqualTypeOf<'sm' | 'md' | null>()
  })

  it('takes the type of the props, and then only parts of it before the last source', () => {
    expectTypeOf(mergeProps<TagProps>({ size: 'sm' }, props)).toEqualTypeOf<TagProps>()
    // @ts-expect-error not a value of `size`
    mergeProps<TagProps>({ size: 'xl' }, props)
    // @ts-expect-error not a prop
    mergeProps<TagProps>({ siz: 'sm' }, props)
    // @ts-expect-error `label` is missing
    mergeProps<TagProps>({ size: 'sm' })
  })
})

describe('mergeProps with props that are added', () => {
  it('gives the later one, also for a name that both have', () => {
    const merged = mergeProps(props, { rows: [{ id: 1 }], label: 2 })

    expectTypeOf(merged.label).toExtend<number>()
    expectTypeOf(merged.rows).toExtend<Row[]>()
    expectTypeOf(mergeProps({ kind: 'a' }, { kind: 'b' }).kind).toExtend<'b'>()
    expectTypeOf(mergeProps(props, { size: 'sm' })).toExtend<TagProps>()
    // @ts-expect-error `label` is a number now
    void (merged satisfies TagProps)
  })

  it('takes more than two sources, and a list of them', () => {
    const list: TagProps[] = [props]

    expectTypeOf(mergeProps({ a: 1 }, props, { c: 'x' }).label).toEqualTypeOf<string>()
    expectTypeOf(mergeProps(...list)).toEqualTypeOf<TagProps>()
    // @ts-expect-error not an object
    void (() => mergeProps(props, 'text'))
  })

  it('leaves a list that is `readonly` in the props as it is', () => {
    const merged = mergeProps({ x: 1 }, { items: ['a'] } as { items: readonly string[] })

    expectTypeOf(merged.items).toEqualTypeOf<readonly string[]>()
  })

  it('returns `T` for two sources of a type parameter', () => {
    const over = <T extends object>(a: T, b: T): T => mergeProps(a, b)

    expect(over({ a: 1 }, { a: 2 })).toEqual({ a: 2 })
  })
})
