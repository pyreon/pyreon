/** Compile-time tests: the names of styles, a number as the value of a field, the events of an element. */
import { describe, expectTypeOf, it } from 'vitest'
import type {
  ButtonAttributes,
  CSSProperties,
  PyreonHTMLAttributes,
  SelectAttributes,
  StyleValue,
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

describe('a style that is not set', () => {
  type Style = PyreonHTMLAttributes['style']

  it('is null, undefined or false for a property', () => {
    expectTypeOf<{ background: string | null }>().toExtend<CSSProperties>()
    expectTypeOf<{ color: false | string }>().toExtend<CSSProperties>()
    expectTypeOf<{ fontFamily: string | undefined }>().toExtend<CSSProperties>()
    expectTypeOf<{ WebkitLineClamp: number | null }>().toExtend<CSSProperties>()
  })

  it('is null, undefined or false for the whole style, also from a function', () => {
    expectTypeOf<false | { color: string }>().toExtend<Style>()
    expectTypeOf<string | null | undefined>().toExtend<Style>()
    expectTypeOf<() => { color: string } | null>().toExtend<Style>()
    expectTypeOf<() => string | undefined>().toExtend<Style>()
    expectTypeOf<() => false | { color: string }>().toExtend<Style>()
  })

  it('is never `true`', () => {
    expectTypeOf<{ color: true }>().not.toExtend<CSSProperties>()
    expectTypeOf<true>().not.toExtend<StyleValue>()
    expectTypeOf<() => true>().not.toExtend<Style>()
  })
})

describe('custom properties', () => {
  it('take a string, a number or nothing', () => {
    const style: CSSProperties = { '--accent': 'red', '--index': 2, '--gap': undefined, '--size': null, '--on': false }
    expectTypeOf(style).toExtend<CSSProperties>()
    // @ts-expect-error an object is no value
    const list: CSSProperties = { '--accent': {} }
    expectTypeOf(list).toExtend<CSSProperties>()
  })

  it('open no other name', () => {
    // @ts-expect-error a name that CSS does not have
    const typo: CSSProperties = { colour: 'red' }
    // @ts-expect-error one dash is no custom property
    const dash: CSSProperties = { '-accent': 'red' }
    // @ts-expect-error a property is written `backgroundColor`
    const kebab: CSSProperties = { 'background-color': 'red' }
    expectTypeOf([typo, dash, kebab]).toExtend<CSSProperties[]>()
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
