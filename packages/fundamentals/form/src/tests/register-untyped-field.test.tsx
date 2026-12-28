/**
 * `useField('email')` reads the form from context, which does not know the
 * field types, so the field is `unknown`. Its `register()` props still spread
 * onto a text-like element, while a field whose type IS known keeps the check
 * that a boolean, Date or array is not bound to a text input.
 *
 * The type half is checked by the package's `tsc --noEmit`. What types cannot
 * see (an untyped boolean field) is a dev warning, tested at runtime below.
 */
import type { Signal } from '@pyreon/reactivity'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { FieldRegisterProps, FormState } from '../index'
import { Form, useField, useForm, useFormContext } from '../index'

const initialValues = {
  email: 'a@b.c',
  age: 3,
  remember: true,
  born: new Date(0),
  tags: ['a', 'b'],
}

function typedForm() {
  return useForm({ initialValues, onSubmit: () => {} })
}

/** Runs `read` inside `<Form of={form}>`, where `useField(name)` finds the form. */
function inForm(read: () => void): void {
  const root = document.createElement('div')
  const Child = () => {
    read()

    return null
  }
  const App = () => <Form of={typedForm()}>{h(Child, {})}</Form>
  mount(h(App, {}), root)()
}

describe('types: an untyped field spreads onto its element', () => {
  it('text, number and checkbox inputs, textarea and select, with no type argument', () => {
    const views = () => {
      const f = useField('email')
      expectTypeOf(f.value()).toEqualTypeOf<unknown>()

      return [
        <input {...f.register()} />,
        <input type="number" {...f.register({ type: 'number' })} />,
        <input type="checkbox" {...f.register({ type: 'checkbox' })} />,
        <textarea {...f.register()} />,
        <select {...f.register()} />,
      ]
    }
    expectTypeOf(views).not.toBeAny()
  })

  it('the untyped context form does the same', () => {
    const views = () => {
      const form = useFormContext()

      return [<input {...form.register('email')} />, <textarea {...form.register('email')} />]
    }
    expectTypeOf(views).not.toBeAny()
  })
})

describe('types: `value` stays the field signal for `any` and generic fields', () => {
  it('a form of `any` values keeps the signal methods and still spreads', () => {
    const views = (form: FormState<Record<string, any>>) => {
      const bag = form.register('x')
      bag.value.peek()

      return <input {...bag} />
    }
    expectTypeOf(views).not.toBeAny()
  })

  it('a generic wrapper reads `T[K]` from the bag', () => {
    function read<T extends Record<string, unknown>, K extends keyof T & string>(form: FormState<T>, name: K): T[K] {
      const bag: FieldRegisterProps<T[K]> = form.register(name)
      const value: T[K] = bag.value()

      return value ?? bag.value.peek()
    }
    expectTypeOf(read).not.toBeAny()
  })

  it('an unknown field has the signal methods too, and reads as unknown', () => {
    const views = () => {
      const { value } = useField('email').register()
      expectTypeOf(value()).toEqualTypeOf<unknown>()
      expectTypeOf(value.peek()).toEqualTypeOf<unknown>()
    }
    expectTypeOf(views).not.toBeAny()
  })
})

describe('types: a known field type is kept', () => {
  it('a type argument and an explicit form give the field signal', () => {
    const views = () => {
      const byName = useField<string>('email')
      const form = typedForm()
      const byForm = useField(form, 'email')
      const age = useField(form, 'age')
      expectTypeOf(byName.register().value).toEqualTypeOf<Signal<string>>()
      expectTypeOf(byForm.register().value).toEqualTypeOf<Signal<string>>()
      expectTypeOf(form.register('age').value).toEqualTypeOf<Signal<number>>()

      return [
        <input {...byName.register()} />,
        <input {...byForm.register()} />,
        <input type="number" {...age.register({ type: 'number' })} />,
        <input type="checkbox" {...useField(form, 'remember').register({ type: 'checkbox' })} />,
      ]
    }
    expectTypeOf(views).not.toBeAny()
  })

  it('rejects a boolean, Date or array field on a text input', () => {
    const views = () => {
      const form = typedForm()

      return [
        // @ts-expect-error — a boolean field needs { type: 'checkbox' }
        <input {...form.register('remember')} />,
        // @ts-expect-error — the same through useField
        <input {...useField(form, 'remember').register()} />,
        // @ts-expect-error — a Date is not an input value
        <input {...form.register('born')} />,
        // @ts-expect-error — an array is not an input value
        <input {...form.register('tags')} />,
      ]
    }
    expectTypeOf(views).not.toBeAny()
  })
})

describe('dev warning: typing replaced a boolean, Date or array with a string', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  type Bag = { onInput: (e: Event) => void }
  const typing = (value: string): Event => ({ target: Object.assign(document.createElement('input'), { value }) }) as never

  /** Binds a field, types into it, and answers the `[Pyreon]` warnings. */
  const warnings = async (bind: () => Bag): Promise<string[]> => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    inForm(() => {
      const bag = bind()
      bag.onInput(typing('2026-01-31'))
      bag.onInput(typing('2026-02-01'))
    })
    await Promise.resolve()

    return warn.mock.calls.map((args) => String(args[0]))
  }

  it.each([
    ['remember', "{ type: 'checkbox' }"],
    ['born', 'a Date'],
    ['tags', 'useFieldArray'],
  ])('typing into useField(%j).register() warns once and names the fix', async (name, fix) => {
    const seen = await warnings(() => useField(name).register())
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain(`[Pyreon] register("${name}")`)
    expect(seen[0]).toContain(fix)
  })

  it('binding alone is silent: a wrapper may still replace `value` and `onInput`', async () => {
    const seen = await warnings(() => {
      const { register } = useField('born')
      register()

      return { onInput: () => {} }
    })
    expect(seen).toEqual([])
  })

  it('is silent for a wrapper that converts the value, before or after the inner onInput', async () => {
    const replaced = await warnings(() => {
      const f = useField<Date>('born')

      return { ...f.register(), onInput: (e: Event) => f.setValue(new Date((e.target as HTMLInputElement).value)) }
    })
    expect(replaced).toEqual([])
    const chained = await warnings(() => {
      const f = useField<Date>('born')
      const base = f.register()

      return {
        ...base,
        onInput: (e: Event) => {
          base.onInput(e)
          f.setValue(new Date((e.target as HTMLInputElement).value))
        },
      }
    })
    expect(chained).toEqual([])
  })

  it('is silent for a string field and for a matching type', async () => {
    expect(await warnings(() => useField('email').register())).toEqual([])
    expect(await warnings(() => useField('age').register({ type: 'number' }))).toEqual([])
    expect(await warnings(() => useField('remember').register({ type: 'checkbox' }))).toEqual([])
    expect(await warnings(() => useField('tags').register({ type: 'file' }))).toEqual([])
  })

  it('is silent in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(await warnings(() => useField('remember').register())).toEqual([])
  })
})
