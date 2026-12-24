/** Compile-time tests: the names of styles, a number as the value of a field, the events of an element. */
import { describe, expectTypeOf, it } from 'vitest'
import type {
  ButtonAttributes,
  CSSProperties,
  PyreonHTMLAttributes,
  SelectAttributes,
  TargetedEvent,
  TextareaAttributes,
} from '../jsx-runtime'

describe('CSSProperties', () => {
  it('has the names with a prefix as a style writes them', () => {
    expectTypeOf<CSSProperties>().toHaveProperty('WebkitLineClamp')
    expectTypeOf<CSSProperties>().toHaveProperty('WebkitFontSmoothing')
    expectTypeOf<CSSProperties>().toHaveProperty('MozOsxFontSmoothing')
    expectTypeOf<CSSProperties>().toHaveProperty('msOverflowStyle')
    expectTypeOf<CSSProperties>().toHaveProperty('backgroundColor')
  })

  it('has no `webkitLineClamp`: it would be written without its first dash', () => {
    expectTypeOf<CSSProperties>().not.toHaveProperty('webkitLineClamp')
  })
})

describe('values and events', () => {
  it('a number is a value of a select, a textarea and a button', () => {
    expectTypeOf<number>().toExtend<SelectAttributes['value']>()
    expectTypeOf<readonly string[]>().toExtend<SelectAttributes['value']>()
    expectTypeOf<number>().toExtend<TextareaAttributes['value']>()
    expectTypeOf<number>().toExtend<ButtonAttributes['value']>()
  })

  it('an element gets an event in `onError`, never a text', () => {
    type OnError = NonNullable<PyreonHTMLAttributes<HTMLImageElement>['onError']>
    expectTypeOf<Parameters<OnError>[0]>().toEqualTypeOf<TargetedEvent<HTMLImageElement>>()
  })

  it('`onToggle` and `onBeforeToggle` say what the state becomes', () => {
    type Details = PyreonHTMLAttributes<HTMLDetailsElement>
    expectTypeOf<Parameters<NonNullable<Details['onToggle']>>[0]['newState']>().toEqualTypeOf<string>()
    expectTypeOf<Parameters<NonNullable<Details['onBeforeToggle']>>[0]['oldState']>().toEqualTypeOf<string>()
  })
})
