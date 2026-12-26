/**
 * Typing into a field whose value is in state of a component. A render builds
 * the page of its component anew, so a write that asks for one takes the field
 * away under the typing hand: the first letter arrives, the rest goes nowhere.
 *
 * What asks for a render is therefore as narrow as it can be: a new value of a
 * `ref()`, and a write through a `reactive()` proxy that the component made.
 * `vue-compat.browser.test.ts` types with real keys. Vue keeps the field in all
 * of these cases, and so will this layer once a render updates the page in place.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { settle } from '@pyreon/test-utils/render-counter'
import { createApp, customRef, defineComponent, inject, provide, reactive, type Ref, ref, shallowRef, toRefs, watch } from '../index'
import { createElement as h } from '../jsx-runtime'

interface Form {
  name: string
}

let page: HTMLElement
let stop: () => void

beforeEach(() => {
  page = document.createElement('div')
  document.body.append(page)
})

afterEach(() => {
  stop()
  page.remove()
})

const component = <P extends Props>(setup: (props: P) => () => VNodeChild): ComponentFn<P> => defineComponent<P>({ setup })

const field = (value: string, write: (value: string) => void): VNodeChild =>
  h('input', { value, onInput: (event: Event) => write((event.target as HTMLInputElement).value) })

const formField = (form: Form): VNodeChild => field(form.name, (value) => (form.name = value))

/** Type into whatever has the focus, one letter at a time. */
async function type(word: string): Promise<void> {
  page.querySelector('input')!.focus()
  for (const letter of word) {
    const focused = document.activeElement
    if (!(focused instanceof HTMLInputElement)) return
    focused.value += letter
    focused.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
}

/** Mounts what `make` gives, types "hello", and returns what was saved. */
async function typed(make: () => [setup: () => () => VNodeChild, saved: () => string]): Promise<string> {
  const [setup, saved] = make()
  stop = createApp(component(setup)).mount(page) as () => void
  await settle()
  await type('hello')

  return saved()
}

const RowField = component<{ row: Form }>((props) => () => formField(props.row))

it.each<[string, () => [setup: () => () => VNodeChild, saved: () => string]]>([
  ['a customRef() that tells of a write a moment later', () => {
    let search!: Ref<string>

    return [() => {
      search = customRef((track, trigger) => {
        let value = ''

        return {
          get: () => {
            track()

            return value
          },
          set: (next) => {
            value = next
            queueMicrotask(trigger)
          },
        }
      })

      return () => field(search.value, (value) => (search.value = value))
    }, () => search.value]
  }],
  ['the object of a ref', () => {
    let form!: Ref<Form>

    return [() => {
      form = ref({ name: '' })

      return () => formField(form.value)
    }, () => form.value.name]
  }],
  ['the same, watched with deep: true', () => {
    let form!: Ref<Form>

    return [() => {
      form = ref({ name: '' })
      watch(form, () => {}, { deep: true })

      return () => formField(form.value)
    }, () => form.value.name]
  }],
  ['the same, in a property of a reactive() object', () => {
    let form!: Ref<Form>

    return [() => {
      form = ref({ name: '' })
      const state = reactive({ form })

      return () => formField(state.form)
    }, () => form.value.name]
  }],
  ['a row of a list in a ref, written by a child', () => {
    let rows!: Ref<Form[]>

    return [() => {
      rows = ref([{ name: '' }])

      return () => h('div', null, h(RowField, { row: rows.value[0]! }))
    }, () => rows.value[0]!.name]
  }],
  ['the object of a ref from provide()', () => {
    let form!: Ref<Form>
    const Field = component(() => {
      const given = inject<Ref<Form>>('form')!

      return () => formField(given.value)
    })

    return [() => {
      form = ref({ name: '' })
      provide('form', form)

      return () => h('div', null, h(Field, null))
    }, () => form.value.name]
  }],
  ['a store', () => {
    const store = reactive({ name: '' })

    return [() => () => formField(store), () => store.name]
  }],
  ['a store that the component passes to reactive()', () => {
    const store = reactive({ name: '' })

    return [() => {
      const form = reactive(store)

      return () => formField(form)
    }, () => store.name]
  }],
  ['toRefs() of a store', () => {
    const store = reactive({ name: '' })

    return [() => {
      const { name } = toRefs(store)

      return () => field(name.value, (value) => (name.value = value))
    }, () => store.name]
  }],
  ['a row of a store that a ref holds', () => {
    const store = reactive({ rows: [{ name: '' }] })

    return [() => {
      const chosen = ref(store.rows[0]!)

      return () => formField(chosen.value)
    }, () => store.rows[0]!.name]
  }],
  ['a row of a store that state of the component holds too', () => {
    const store = reactive({ rows: [{ name: '' }] })

    return [() => {
      const state = reactive({ chosen: store.rows[0]! })

      return () => h('label', null, formField(store.rows[0]!), String(state.chosen.name.length < 9))
    }, () => store.rows[0]!.name]
  }],
])('keeps the field: %s', async (_what, make) => {
  expect(await typed(make)).toBe('hello')
})

it.each<[string, () => [setup: () => () => VNodeChild, saved: () => string]]>([
  ['a string in a ref', () => {
    let name!: Ref<string>

    return [() => {
      name = ref('')

      return () => field(name.value, (value) => (name.value = value))
    }, () => name.value]
  }],
  ['a new object for a ref', () => {
    let form!: Ref<Form>

    return [() => {
      form = shallowRef({ name: '' })

      return () => field(form.value.name, (name) => (form.value = { name }))
    }, () => form.value.name]
  }],
  ['a reactive() object of the component', () => {
    let form!: Form

    return [() => {
      form = reactive({ name: '' })

      return () => formField(form)
    }, () => form.name]
  }],
])('loses the field after a letter, unlike Vue: %s', async (_what, make) => {
  expect(await typed(make)).toBe('h')
})
