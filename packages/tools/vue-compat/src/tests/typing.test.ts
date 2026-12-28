/**
 * Typing into a field whose value is in state of a component, of its parent or
 * of a module. A render that made the page anew would take the field away under
 * the typing hand: the first letter arrives, the rest goes nowhere. Every kind
 * of state runs on Vue and on this layer, and on both the whole word is saved
 * from one and the same field. `vue-compat.browser.test.ts` types with real keys.
 */
import type { Ref } from 'vue'
import { type Api, layer, Side, vue } from './fixtures/two-sides'

interface Form {
  name: string
}

type Shows = () => unknown
/** Gives the component with the field, and what is saved. */
type State = (kit: Api & { make: (setup: (props: { row: Form }) => Shows, props?: string[]) => unknown }) => [component: unknown, saved: () => unknown]

const field = ({ h }: Api, value: unknown, write: (value: string) => void): unknown =>
  h('input', { value, onInput: (event: Event) => write((event.target as HTMLInputElement).value) })

const nameOf = (api: Api, form: Form): unknown => field(api, form.name, (name) => (form.name = name))

/** The state is made in the setup, so it is known once the page is there. */
function own(kit: Parameters<State>[0], setup: () => [shown: Shows, saved: () => unknown]): ReturnType<State> {
  let saved: () => unknown
  const Page = kit.make(() => {
    const [shown, read] = setup()
    saved = read

    return shown
  })

  return [Page, () => saved()]
}

/** A component that gets a row of a list from its parent. */
const child = (kit: Parameters<State>[0], setup: (props: { row: Form }) => Shows, row: () => Form): Shows => {
  const Child = kit.make(setup, ['row'])

  return () => kit.h('div', null, [kit.h(Child, { row: row() })])
}

/** A search field that waits until the user stops. */
const later = (api: Api, delay: number): Ref<string> => {
  let value = ''
  let timer: ReturnType<typeof setTimeout>

  return api.customRef((track, trigger) => ({
    get: () => {
      track()

      return value
    },
    set: (next) => {
      value = next
      clearTimeout(timer)
      if (delay) timer = setTimeout(trigger, delay)
      else trigger()
    },
  }))
}

const states: Record<string, State> = {
  'a string in a ref': (kit) =>
    own(kit, () => {
      const name = kit.ref('')

      return [() => field(kit, name.value, (value) => (name.value = value)), () => name.value]
    }),
  'the object of a ref': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })

      return [() => nameOf(kit, form.value), () => form.value.name]
    }),
  'a row of a list in a ref': (kit) =>
    own(kit, () => {
      const rows = kit.ref([{ name: '' }])

      return [() => nameOf(kit, rows.value[0]!), () => rows.value[0]!.name]
    }),
  'a Map in a ref': (kit) =>
    own(kit, () => {
      const names = kit.ref(new Map([['a', '']]))

      return [() => field(kit, names.value.get('a'), (value) => names.value.set('a', value)), () => names.value.get('a')]
    }),
  'a new object for a ref': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })

      return [() => field(kit, form.value.name, (name) => (form.value = { name })), () => form.value.name]
    }),
  'a reactive() object': (kit) =>
    own(kit, () => {
      const form = kit.reactive({ name: '' })

      return [() => nameOf(kit, form), () => form.name]
    }),
  'an object inside of a reactive() one': (kit) =>
    own(kit, () => {
      const state = kit.reactive({ user: { name: '' } })

      return [() => nameOf(kit, state.user), () => state.user.name]
    }),
  'toRefs() of a reactive() object': (kit) =>
    own(kit, () => {
      const form = kit.reactive({ name: '' })
      const { name } = kit.toRefs(form)

      return [() => field(kit, name.value, (value) => (name.value = value)), () => form.name]
    }),
  'a store': (kit) => {
    const store = kit.reactive({ name: '' })

    return [kit.make(() => () => nameOf(kit, store)), () => store.name]
  },
  'toRefs() of a store': (kit) => {
    const store = kit.reactive({ name: '' })

    return own(kit, () => {
      const { name } = kit.toRefs(store)

      return [() => field(kit, name.value, (value) => (name.value = value)), () => store.name]
    })
  },
  'a store that the component passes to reactive()': (kit) => {
    const store = kit.reactive({ name: '' })

    return own(kit, () => {
      const form = kit.reactive(store)

      return [() => nameOf(kit, form), () => store.name]
    })
  },
  'an object of a module that the component passes to reactive()': (kit) => {
    const plain = { name: '' }

    return own(kit, () => {
      const form = kit.reactive(plain)

      return [() => nameOf(kit, form), () => plain.name]
    })
  },
  'an object of a store in a ref': (kit) => {
    const store = kit.reactive({ user: { name: '' } })

    return own(kit, () => {
      const user = kit.ref(store.user)

      return [() => nameOf(kit, user.value), () => store.user.name]
    })
  },
  'an object of a store in a shallowRef()': (kit) => {
    const store = kit.reactive({ user: { name: '' } })

    return own(kit, () => {
      const user = kit.shallowRef(store.user)

      return [() => nameOf(kit, user.value), () => store.user.name]
    })
  },
  'an object of a store in a reactive() one, written there': (kit) => {
    const store = kit.reactive({ user: { name: '' } })

    return own(kit, () => {
      const state = kit.reactive({ user: store.user })

      return [() => nameOf(kit, state.user), () => store.user.name]
    })
  },
  'an object of a store in a reactive() one, written in the store': (kit) => {
    const store = kit.reactive({ user: { name: '' } })

    return own(kit, () => {
      const state = kit.reactive({ user: store.user })

      return [() => kit.h('div', null, [nameOf(kit, store.user), String(state.user === store.user)]), () => store.user.name]
    })
  },
  'the object of a ref in a module': (kit) => {
    const form = kit.ref({ name: '' })

    return [kit.make(() => () => nameOf(kit, form.value)), () => form.value.name]
  },
  'the same, in a property of a reactive() object': (kit) => {
    const form = kit.ref({ name: '' })

    return own(kit, () => {
      const state = kit.reactive({ form })

      return [() => nameOf(kit, state.form), () => form.value.name]
    })
  },
  'a ref of the component in a property of a reactive() object': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })
      const state = kit.reactive({ form })

      return [() => nameOf(kit, state.form), () => form.value.name]
    }),
  'a row of a reactive() list of the parent': (kit) =>
    own(kit, () => {
      const rows = kit.reactive([{ name: '' }])

      return [child(kit, (props) => () => nameOf(kit, props.row), () => rows[0]!), () => rows[0]!.name]
    }),
  'a row of a list in a ref of the parent': (kit) =>
    own(kit, () => {
      const rows = kit.ref([{ name: '' }])

      return [child(kit, (props) => () => nameOf(kit, props.row), () => rows.value[0]!), () => rows.value[0]!.name]
    }),
  'the same, passed to reactive() in the child': (kit) =>
    own(kit, () => {
      const rows = kit.ref([{ name: '' }])
      const setup = (props: { row: Form }): Shows => {
        const row = kit.reactive(props.row)

        return () => nameOf(kit, row)
      }

      return [child(kit, setup, () => rows.value[0]!), () => rows.value[0]!.name]
    }),
  'the same, in a ref of the child': (kit) =>
    own(kit, () => {
      const rows = kit.ref([{ name: '' }])
      const setup = (props: { row: Form }): Shows => {
        const row = kit.ref(props.row)

        return () => nameOf(kit, row.value)
      }

      return [child(kit, setup, () => rows.value[0]!), () => rows.value[0]!.name]
    }),
  'a row of a store in a ref of the child': (kit) => {
    const store = kit.reactive({ rows: [{ name: '' }] })
    const setup = (props: { row: Form }): Shows => {
      const row = kit.ref(props.row)

      return () => nameOf(kit, row.value)
    }

    return [kit.make(() => child(kit, setup, () => store.rows[0]!)), () => store.rows[0]!.name]
  },
  'a draft of a store': (kit) => {
    const store = kit.reactive({ name: '' })

    return own(kit, () => {
      const draft = kit.reactive({ ...store })

      return [() => nameOf(kit, draft), () => draft.name]
    })
  },
  'the object of a ref from provide()': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })
      kit.provide('form', form)
      const setup = (): Shows => {
        const given = kit.inject<Ref<Form>>('form')!

        return () => nameOf(kit, given.value)
      }

      return [child(kit, setup, () => form.value), () => form.value.name]
    }),
  'a store from provide()': (kit) => {
    const store = kit.reactive({ name: '' })

    return own(kit, () => {
      kit.provide('form', store)
      const setup = (): Shows => {
        const given = kit.inject<Form>('form')!

        return () => nameOf(kit, given)
      }

      return [child(kit, setup, () => store), () => store.name]
    })
  },
  'the object of a shallowRef()': (kit) =>
    own(kit, () => {
      const form = kit.shallowRef({ name: '' })

      return [() => nameOf(kit, form.value), () => form.value.name]
    }),
  'an object inside of a shallowReactive() one': (kit) =>
    own(kit, () => {
      const state = kit.shallowReactive({ user: { name: '' } })

      return [() => nameOf(kit, state.user), () => state.user.name]
    }),
  'a computed() with a setter': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })
      const name = kit.computed({ get: () => form.value.name, set: (value: string) => (form.value.name = value) })

      return [() => field(kit, name.value, (value) => (name.value = value)), () => form.value.name]
    }),
  'a computed() with a setter, shown next to the field': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })
      const loud = kit.computed({ get: () => form.value.name.toUpperCase(), set: (value: string) => (form.value.name = value) })

      return [() => kit.h('div', null, [field(kit, form.value.name, (value) => (loud.value = value)), loud.value]), () => form.value.name]
    }),
  'the object of a ref, watched with deep: true': (kit) =>
    own(kit, () => {
      const form = kit.ref({ name: '' })
      kit.watch(form, () => {}, { deep: true })

      return [() => nameOf(kit, form.value), () => form.value.name]
    }),
  'a row of a store that the component has chosen': (kit) => {
    const store = kit.reactive({ rows: [{ name: '' }] })

    return own(kit, () => {
      const chosen = kit.ref<Form | null>(null)
      chosen.value = store.rows[0]!

      return [() => nameOf(kit, chosen.value!), () => store.rows[0]!.name]
    })
  },
  'a customRef()': (kit) =>
    own(kit, () => {
      const name = later(kit, 0)

      return [() => field(kit, name.value, (value) => (name.value = value)), () => name.value]
    }),
  'a customRef() that tells of a write a moment later': (kit) =>
    own(kit, () => {
      const name = later(kit, 1)

      return [() => field(kit, name.value, (value) => (name.value = value)), () => name.value]
    }),
  'a customRef() of a module': (kit) => {
    const name = later(kit, 0)

    return [kit.make(() => () => field(kit, name.value, (value) => (name.value = value))), () => name.value]
  },
}

/** Types "hello" into whatever has the focus, one letter at a time. Returns what is saved, and whether it was one field all the time. */
async function typed(side: Side, state: State): Promise<[saved: unknown, isSameField: boolean]> {
  const { api, page } = side
  const make: Parameters<State>[0]['make'] = (setup, props = []) => api.defineComponent({ props, setup } as never)
  const [component, saved] = state({ ...api, make })
  document.body.append(page)
  const stop = api.mount(component, page)
  await side.settle()
  const first = page.querySelector('input')!
  first.focus()
  for (const letter of 'hello') {
    const focused = document.activeElement
    if (!(focused instanceof HTMLInputElement)) break
    focused.value += letter
    focused.dispatchEvent(new Event('input', { bubbles: true }))
    await side.settle()
    // For the ref that tells of a write a moment later.
    await new Promise((resolve) => setTimeout(resolve, 2))
    await side.settle()
  }
  const isSameField = page.querySelector('input') === first
  stop()
  page.remove()

  return [saved(), isSameField]
}

it.each(Object.entries(states))('keeps the field, as Vue does: %s', async (_what, state) => {
  expect(await typed(new Side('Vue', vue), state)).toEqual(['hello', true])
  expect(await typed(new Side('here', layer), state)).toEqual(['hello', true])
})
