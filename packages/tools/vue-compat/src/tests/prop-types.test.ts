/**
 * The types that `setup` gets for the `props` option. The expected ones are
 * what Vue 3.5 gives for the same declarations. The type check of the package
 * is the test; the last case mounts one of them.
 */
import type { ComponentFn, Props } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createApp, defineComponent, type ExtractPropTypes, type ExtractPublicPropTypes, h, type PropType } from '../index'
import { jsx } from '../jsx-runtime'

interface User {
  id: number
  name: string
}

type Id = string | number

interface ButtonProps {
  label: string
  onClick?: () => void
}

class Money {
  constructor(readonly cents: number) {}
}

/** The type of the prop that is declared as `D`, as `setup` sees it. */
type Prop<D> = ExtractPropTypes<{ prop: D }>[keyof ExtractPropTypes<{ prop: D }>]

type Flat<T> = { [K in keyof T]: T[K] }

const declare = <const D>(declaration: D): Prop<D> => declaration as Prop<D>

describe('the props of setup have the types of the props option', () => {
  it('a constructor, alone and with `required` or a default', () => {
    expectTypeOf(declare(String)).toEqualTypeOf<string | undefined>()
    expectTypeOf(declare(Number)).toEqualTypeOf<number | undefined>()
    expectTypeOf(declare(Array)).toEqualTypeOf<unknown[] | undefined>()
    expectTypeOf(declare(Object)).toEqualTypeOf<Record<string, any> | undefined>()
    expectTypeOf(declare(Function)).toEqualTypeOf<Function | undefined>()
    expectTypeOf(declare(Date)).toEqualTypeOf<Date | undefined>()
    expectTypeOf(declare(Symbol)).toEqualTypeOf<symbol | undefined>()
    expectTypeOf(declare(BigInt)).toEqualTypeOf<bigint | undefined>()
    expectTypeOf(declare(Money)).toEqualTypeOf<Money | undefined>()
    expectTypeOf(declare(null)).toBeAny()

    // An absent Boolean is `false`.
    expectTypeOf(declare(Boolean)).toEqualTypeOf<boolean>()
    expectTypeOf(declare({ type: Boolean })).toEqualTypeOf<boolean>()

    expectTypeOf(declare({ type: String })).toEqualTypeOf<string | undefined>()
    expectTypeOf(declare({ type: String, required: false })).toEqualTypeOf<string | undefined>()
    expectTypeOf(declare({ type: String, required: true })).toEqualTypeOf<string>()
    expectTypeOf(declare({ type: Number, default: 1 })).toEqualTypeOf<number>()
    expectTypeOf(declare({ type: Array, default: () => [] })).toEqualTypeOf<unknown[]>()
    expectTypeOf(declare({ type: Object, required: true })).toEqualTypeOf<Record<string, any>>()
    expectTypeOf(declare({ type: Function, required: true })).toEqualTypeOf<Function>()
    expectTypeOf(declare({ type: Boolean, default: true })).toEqualTypeOf<boolean>()
    expectTypeOf(declare({ type: String, default: undefined })).toEqualTypeOf<string | undefined>()
  })

  it('a PropType, alone and with `required` or a default', () => {
    expectTypeOf(declare(String as PropType<'a' | 'b'>)).toEqualTypeOf<'a' | 'b' | undefined>()
    expectTypeOf(declare({ type: String as PropType<string>, required: true })).toEqualTypeOf<string>()
    expectTypeOf(declare({ type: Number as PropType<1 | 2>, default: 1 })).toEqualTypeOf<1 | 2>()
    expectTypeOf(declare({ type: Boolean as PropType<boolean>, required: true })).toEqualTypeOf<boolean>()
    expectTypeOf(declare({ type: Array as PropType<User[]>, required: true })).toEqualTypeOf<User[]>()
    expectTypeOf(declare({ type: Array as PropType<string[]>, default: () => [] })).toEqualTypeOf<string[]>()
    expectTypeOf(declare({ type: Object as PropType<User> })).toEqualTypeOf<User | undefined>()
    expectTypeOf(declare({ type: Object as PropType<User>, default: () => ({ id: 1, name: 'Ann' }) })).toEqualTypeOf<User>()
    expectTypeOf(declare({ type: Function as PropType<(id: Id) => void>, required: true })).toEqualTypeOf<(id: Id) => void>()
    expectTypeOf(declare({ type: Object as PropType<User | null>, required: true })).toEqualTypeOf<User | null>()
  })

  it('a list of constructors, alone and with `required` or a default', () => {
    expectTypeOf(declare([String, Number])).toEqualTypeOf<string | number | undefined>()
    expectTypeOf(declare({ type: [String, Number], required: true })).toEqualTypeOf<string | number>()
    expectTypeOf(declare({ type: [Boolean, String], default: 'a' })).toEqualTypeOf<boolean | string>()
    expectTypeOf(declare({ type: [Date, Object], required: true })).toEqualTypeOf<Date | Record<string, any>>()
    expectTypeOf(declare({ type: [String, null], required: true })).toEqualTypeOf<string | null>()
    expectTypeOf(declare({ type: [String, Number] as PropType<Id>, required: true })).toEqualTypeOf<Id>()
  })

  it('a default without a type', () => {
    expectTypeOf<Prop<{ default: string }>>().toEqualTypeOf<string>()
    expectTypeOf<Prop<{ default: () => number[] }>>().toEqualTypeOf<number[]>()
  })

  it('setup gets them without an annotation, and shows them', () => {
    const Button = defineComponent({
      props: {
        label: { type: String as PropType<string>, required: true },
        size: { type: String as PropType<'s' | 'm'>, default: 'm', validator: (size: string) => size !== '' },
        user: { type: Object as PropType<User>, required: true },
        count: Number,
        on: Boolean,
        tags: { type: Array as PropType<string[]>, default: () => [] },
        tone: { default: 'plain' },
        id: { type: [String, Number], required: true },
        onPick: Function as PropType<(id: Id) => void>,
      },
      setup(props, { emit, slots }) {
        expectTypeOf(props.label).toEqualTypeOf<string>()
        expectTypeOf(props.size).toEqualTypeOf<'s' | 'm'>()
        expectTypeOf(props.count).toEqualTypeOf<number | undefined>()
        expectTypeOf(props.on).toEqualTypeOf<boolean>()
        expectTypeOf(props.tags).toEqualTypeOf<string[]>()
        // A default says which type, not which value.
        expectTypeOf(props.tone).toEqualTypeOf<string>()
        expectTypeOf(props.id).toEqualTypeOf<Id>()
        expectTypeOf(props.onPick).toEqualTypeOf<((id: Id) => void) | undefined>()
        // What is not declared arrives too, and nothing is known of it.
        expectTypeOf(props.children).toBeUnknown()
        const onClick = () => {
          props.onPick?.(props.user.id)
          emit('click')
        }

        return () => h('button', { onClick, disabled: props.on }, props.label, props.tags.join(), props.user.name, props.count, slots.default?.())
      },
    })
    // Whoever uses it may pass anything, as before.
    expectTypeOf(Button).toEqualTypeOf<ComponentFn>()

    const page = document.createElement('div')
    const end = mount(jsx(Button, { id: 1, label: 'Save', user: { id: 1, name: 'Ann' }, tags: ['x', 'y'] }), page)
    expect(page.querySelector('button')!.textContent).toBe('Savex,yAnn')
    end()
  })

  it('a list of names says nothing of the types', () => {
    const List = defineComponent({
      props: ['label', 'user'],
      setup: (props) => {
        expectTypeOf(props.label).toBeAny()
        expectTypeOf(props.other).toBeUnknown()

        return () => h('p', null, props.label, props.user.name)
      },
    })
    expectTypeOf(List).toEqualTypeOf<ComponentFn>()
  })

  it('setup may still name the types itself', () => {
    const ByAnnotation = defineComponent({
      props: { label: { type: String, required: true }, size: [String, Number] },
      setup: (props: { label: string; size?: Id }) => () => h('p', null, props.label, props.size),
    })
    expectTypeOf(ByAnnotation).toEqualTypeOf<ComponentFn<{ label: string; size?: Id }>>()
    // @ts-expect-error -- a parent has to pass the props that `setup` asks for
    h(ByAnnotation, { label: 1 })

    const ByArgument = defineComponent<{ label: string; onPick: () => void }>({
      props: { label: String, onPick: Function },
      setup: (props) => () => h('button', { onClick: props.onPick }, props.label),
    })
    expectTypeOf(ByArgument).toEqualTypeOf<ComponentFn<{ label: string; onPick: () => void }>>()

    const WithoutProps = defineComponent({ setup: (props) => () => h('p', null, String(props.any)) })
    expectTypeOf(WithoutProps).toEqualTypeOf<ComponentFn<Props>>()

    const AsFunction = defineComponent((props: { label: string }) => h('p', null, props.label))
    expectTypeOf(AsFunction).toEqualTypeOf<ComponentFn<{ label: string }>>()
  })

  it('an interface may describe the props', () => {
    const ByArgument = defineComponent<ButtonProps>({ props: ['label'], setup: (props) => () => h('b', null, props.label) })
    expectTypeOf(ByArgument).toEqualTypeOf<ComponentFn<ButtonProps>>()
    const ByAnnotation = defineComponent({ props: { label: String }, setup: (props: ButtonProps) => () => h('b', null, props.label) })
    expectTypeOf(ByAnnotation).toEqualTypeOf<ComponentFn<ButtonProps>>()
    const AsFunction = defineComponent((props: ButtonProps) => h('b', null, props.label))
    expectTypeOf(AsFunction).toEqualTypeOf<ComponentFn<ButtonProps>>()
  })

  it('props that are declared elsewhere, or below setup, are known too', () => {
    const shared = { label: { type: String, required: true }, size: Number } as const
    defineComponent({
      props: { ...shared, level: { type: Number, required: true, validator: (level) => level !== 0 } },
      setup(props) {
        expectTypeOf(props.label).toEqualTypeOf<string>()
        expectTypeOf(props.level).toEqualTypeOf<number>()

        return () => h('p', null, props.label)
      },
    })
    defineComponent({
      setup(props) {
        expectTypeOf(props.label).toEqualTypeOf<string>()
        expectTypeOf(props.size).toEqualTypeOf<number | undefined>()

        return () => h('p', null, props.label)
      },
      props: shared,
    })
  })

  it('a component with props is still a root and a child', () => {
    const App = defineComponent({ props: { title: String }, setup: (props) => () => h('h1', null, props.title) })
    const page = document.createElement('div')
    createApp(App, { title: 'Hello' }).mount(page)
    expect(page.textContent).toBe('Hello')
    expectTypeOf(h(App)).toEqualTypeOf(h('p'))
  })

  it('a parent may leave out what has a default', () => {
    const declared = { label: { type: String, required: true }, size: { type: String, default: 'm' }, on: Boolean } as const
    expectTypeOf<Flat<ExtractPropTypes<typeof declared>>>().toEqualTypeOf<{ label: string; size: string; on: boolean }>()
    expectTypeOf<Flat<ExtractPublicPropTypes<typeof declared>>>().toEqualTypeOf<{ label: string; size?: string; on?: boolean }>()
  })
})
