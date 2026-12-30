/** Compile-time tests: which modules `lazy` takes, and the props of what it returns. */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { lazy } from '../lazy'
import type { ComponentFn, ExtractProps, VNodeChild } from '../types'

interface ChartProps {
  rows: number[]
}

const module_ = {
  Chart: (props: ChartProps): VNodeChild => props.rows.length,
  Empty: (): VNodeChild => null,
  List: <T,>(props: { rows: T[]; text: (row: T) => string }): VNodeChild => props.rows.map(props.text).join(),
  default: (props: ChartProps): VNodeChild => props.rows.length,
}

const load = (): Promise<typeof module_> => Promise.resolve(module_)

describe('lazy', () => {
  it('takes a named export through `then`', () => {
    const Chart = lazy(() => load().then((m) => ({ default: m.Chart })))
    const Empty = lazy(() => load().then((m) => ({ default: m.Empty })))

    expectTypeOf<ExtractProps<typeof Chart>>().toEqualTypeOf<ChartProps>()
    expect(typeof Empty.preload).toBe('function')
    // @ts-expect-error `rows` is a list of numbers
    void (() => Chart({ rows: 'x' }))
  })

  it('takes a module with a default export, a component with a type parameter, and the props as a type', () => {
    expectTypeOf<ExtractProps<ReturnType<typeof plain>>>().toEqualTypeOf<ChartProps>()
    const List = lazy(() => load().then((m) => ({ default: m.List })))
    void (() => List({ rows: [1], text: () => 'x' }))
    const Typed = lazy<ChartProps>(() => load())

    expectTypeOf<ExtractProps<typeof Typed>>().toEqualTypeOf<ChartProps>()
  })

  it('refuses a module without a component', () => {
    // @ts-expect-error no `default`
    lazy(() => Promise.resolve({ Chart: module_.Chart }))
    // @ts-expect-error `default` is not a component
    lazy(() => Promise.resolve({ default: 1 }))
    // @ts-expect-error the props are others
    lazy<{ a: number }>(() => Promise.resolve({ default: module_.Chart as ComponentFn<ChartProps> }))
  })
})

function plain() {
  return lazy(() => load())
}
