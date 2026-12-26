/**
 * A dimension can have the name of a prop that the wrapped component has too.
 * Rocketstyle reads the prop itself, so its type is the one of the dimension.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import rocketstyle from '../init'
import type { ExtractProps } from '../types/utils'

type Direction = 'inline' | 'rows' | ('inline' | 'rows')[]
const Base = (props: { direction?: Direction; gap?: number; title: string }) => String(props.title)

const Section = rocketstyle({ dimensions: { directions: 'direction' }, useBooleans: false })({
  name: 'Section',
  component: Base,
}).directions({ column: {}, row: {} })

type Props = ExtractProps<typeof Section>

describe('a dimension named like a prop of the wrapped component', () => {
  it('takes the values of the dimension', () => {
    const row: Props = { title: 'a', direction: 'row' }
    const accessor: Props = { title: 'a', direction: () => 'column' }
    expect([row.title, accessor.title]).toEqual(['a', 'a'])

    // @ts-expect-error a value of the wrapped component, not of the dimension
    const inline: Props = { title: 'a', direction: 'inline' }
    expect(inline.title).toBe('a')
  })

  it('leaves the other props as they are', () => {
    expectTypeOf<Props['gap']>().toEqualTypeOf<number | undefined>()
    expectTypeOf<Props['title']>().toEqualTypeOf<string>()
    // @ts-expect-error `title` is still required
    const missing: Props = { direction: 'row' }
    expect(missing).toBeDefined()
  })

  it('keeps the prop of the component while the dimension has no values', () => {
    const Plain = rocketstyle({ dimensions: { directions: 'direction' }, useBooleans: false })({
      name: 'Plain',
      component: Base,
    })
    const props: ExtractProps<typeof Plain> = { title: 'a', direction: ['inline', 'rows'] }
    expect(props.direction).toHaveLength(2)
  })

  it('works when a default for the same prop comes from attrs', () => {
    const WithDefault = Section.attrs<{ direction?: string }>((props) => ({
      'data-direction': props.direction ?? 'column',
    }))
    const props: ExtractProps<typeof WithDefault> = { title: 'a', direction: 'column' }
    expect(props.direction).toBe('column')
  })
})

describe('a required prop named like a dimension that has no values', () => {
  const Field = (props: { variant: 'solid' | 'ghost'; title: string }) => props.title
  const plain = () => rocketstyle()({ name: 'Field', component: Field })
  const One = plain().sizes({ sm: {} })
  const Two = plain().sizes({ sm: {} }).states({ on: {} })

  it('stays as it is after one dimension call', () => {
    type OneProps = ExtractProps<typeof One>
    const props: OneProps = { title: 'a', variant: 'ghost', size: 'sm' }
    expectTypeOf<OneProps['variant']>().toEqualTypeOf<'solid' | 'ghost'>()

    // @ts-expect-error `variant` is still required
    const missing: OneProps = { title: 'a' }
    // @ts-expect-error `state` has no values yet, and the component has no such prop
    const state: OneProps = { title: 'a', variant: 'ghost', state: 'on' }
    expect([props.size, missing.title, state.title]).toEqual(['sm', 'a', 'a'])
  })

  it('stays as it is after two dimension calls', () => {
    type TwoProps = ExtractProps<typeof Two>
    const props: TwoProps = { title: 'a', variant: 'solid', size: 'sm', state: 'on' }
    expectTypeOf<TwoProps['variant']>().toEqualTypeOf<'solid' | 'ghost'>()

    // @ts-expect-error `variant` is still required
    const missing: TwoProps = { title: 'a', size: 'sm' }
    expect([props.state, missing.title]).toEqual(['on', 'a'])
  })

  it('is optional and takes the values of the dimension when that has some', () => {
    const Three = Two.variants({ primary: {} })
    type ThreeProps = ExtractProps<typeof Three>
    const props: ThreeProps[] = [{ title: 'a' }, { title: 'a', variant: 'primary' }]
    // @ts-expect-error a value of the wrapped component, not of the dimension
    const own: ThreeProps = { title: 'a', variant: 'ghost' }
    expect([props.length, own.title]).toEqual([2, 'a'])
  })
})
