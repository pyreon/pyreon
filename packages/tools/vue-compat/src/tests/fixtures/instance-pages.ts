import type { Ref } from 'vue'
import type { Api, Difference, Side, Steps } from './two-sides'

type Say = (what: string) => void
type Render = () => unknown
type Props = Record<string, unknown>
type Context = { slots: { default?: () => unknown }; emit: (event: string, ...args: unknown[]) => void }
type Kit = Api & {
  say: Say
  /** A component. The names of its props are declared. */
  make: (props: string[], setup: (props: Props, context: Context) => Render) => unknown
  /** Says each hook of the component being set up. */
  hooks: (name: string) => void
}
type Page = (kit: Kit) => Steps

const HOOKS = ['onBeforeMount', 'onMounted', 'onBeforeUpdate', 'onUpdated', 'onBeforeUnmount', 'onUnmounted'] as const

function kitOf({ api, say }: Side): Kit {
  return {
    ...api,
    say,
    make: (props, setup) => api.defineComponent({ props, inheritAttrs: false, setup } as never),
    hooks: (name) => {
      for (const hook of HOOKS) api[hook](() => say(`${name} ${hook}`))
    },
  }
}

/** A component with a number of its own that grows by a click, and all its hooks. */
const counter = ({ make, ref, h, say, hooks }: Kit, name = 'counter'): unknown =>
  make(['label'], (props) => {
    const n = ref(0)
    say(`${name} setup`)
    hooks(name)

    return () => {
      say(`${name} render`)

      return h('button', { onClick: () => n.value++ }, [`${String(props.label ?? '')}${n.value}`])
    }
  })

const pages: Record<string, (page: Element) => Page> = {
  'state survives a render of the parent': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const title = ref('a')

    return [
      make([], () => () => h('div', null, [h('h1', null, [title.value]), h(Counter)])),
      () => page.querySelector('button')!.click(),
      () => void (title.value = 'b'),
      () => page.querySelector('button')!.click(),
    ]
  },
  'a new prop reaches the component, the same one does not render it': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const [label, other] = [ref('x'), ref(0)]

    return [
      make([], () => () => h('div', { title: String(other.value) }, [h(Counter, { label: label.value })])),
      () => page.querySelector('button')!.click(),
      () => void (label.value = 'y'),
      () => void other.value++,
    ]
  },
  'a list with keys takes its rows along': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const rows = ref([1, 2, 3])

    return [
      make([], () => () => h('ul', null, rows.value.map((row) => h(Counter, { key: row, label: `${row}:` })))),
      () => page.querySelectorAll('button')[1]!.click(),
      () => void (rows.value = [2, 1, 3]),
      () => void (rows.value = [2, 3]),
      () => void (rows.value = [2, 3, 4]),
      () => void (rows.value = []),
    ]
  },
  'a class and a style can be lists, and their objects change in place': () => ({ make, ref, reactive, h }) => {
    const [on, late] = [ref(false), ref<unknown>(null)]
    const [look, names] = [reactive<Props>({ color: 'red' }), reactive<Props>({ a: true, b: false })]
    const Panel = make(['class', 'style'], (props) => () => h('section', { title: JSON.stringify([props.class, props.style]), class: props.class, style: props.style }))

    return [
      make([], () => () =>
        h('div', null, [
          h('p', { class: ['x', names, on.value && 'on', [null, 'deep']], style: [{ color: 'blue', margin: '1px' }, look, late.value] }),
          h('i', { class: names, style: look }),
          h('b', { class: [], style: [] }),
          h('u', { style: ['color: red; /* no; */ margin: 2px', null, false, [{ color: 'green' }], 'background: url(data:image/png;base64,AA==)'] }),
          h(Panel, { class: [names, 'panel'], style: [look, { margin: '3px' }] }),
        ])),
      () => void (look.color = 'black'),
      () => void (names.b = true),
      () => void (on.value = true),
      () => void (late.value = { color: 'white', padding: '1px' }),
      () => void (late.value = 'color: gray'),
      () => void (late.value = undefined),
      () => void delete look.color,
      () => void (names.a = false),
    ]
  },
  'a child gets a style object as it is': () => ({ make, ref, h, say, watch }) => {
    class Look {
      color = 'red'
      darker = (): string => 'black'
      name(): string {
        return 'look'
      }
    }
    const [n, late, big] = [ref(0), ref<unknown>({ color: 'blue' }), new Look()]
    const plain: Props = { color: 'red' }
    const Child = make(['style'], (props) => {
      watch(() => props.style, () => say('another style'))

      return () => {
        const { style } = props
        say(`render ${style === plain} ${style instanceof Look && style.name()}`)

        return h('i', { style: style === big ? { color: big.darker() } : style })
      }
    })

    return [
      make([], () => () => h('p', { title: String(n.value) }, [h(Child, { style: plain }), h(Child, { style: big }), h(Child, { style: late.value }), h(Child, { style: { margin: '1px' } })])),
      () => void n.value++,
      () => {
        plain.color = 'green'
        n.value++
      },
      () => void (late.value = plain),
      () => void (late.value = 'color: gray'),
      () => void (late.value = null),
    ]
  },
  'an element without a class has no such attribute': () => ({ make, ref, h }) => {
    const name = ref<unknown>(undefined)
    const Child = make(['class'], (props) => () => h('b', { class: props.class }))

    return [
      make([], () => () =>
        h('p', { class: name.value }, [h('i', name.value == null ? {} : { class: name.value }), h('u', { class: [name.value] }), h(Child, { class: name.value })])),
      () => void (name.value = 'a'),
      () => void (name.value = null),
      () => void (name.value = ''),
      () => void (name.value = { a: true }),
      () => void (name.value = undefined),
    ]
  },
  'a list without keys goes on by its places': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const rows = ref([1, 2, 3])

    return [
      make([], () => () => h('ul', null, rows.value.map((row) => h(Counter, { label: `${row}:` })))),
      () => page.querySelectorAll('button')[0]!.click(),
      () => void (rows.value = [2, 1, 3]),
      () => void (rows.value = [3]),
    ]
  },
  'a condition ends the component, and starts another one': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const open = ref(true)

    return [
      make([], () => () => h('div', null, [open.value ? h(Counter) : null, h('i')])),
      () => page.querySelector('button')!.click(),
      () => void (open.value = false),
      () => void (open.value = true),
    ]
  },
  'another key makes another component': (page) => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const id = ref(1)

    return [
      make([], () => () => h('div', null, [h(Counter, { key: id.value })])),
      () => page.querySelector('button')!.click(),
      () => void id.value++,
    ]
  },
  'a component in the place of another one': (page) => (kit) => {
    const { make, ref, h } = kit
    const [One, Two] = [counter(kit, 'one'), counter(kit, 'two')]
    const first = ref(true)

    return [
      make([], () => () => h('div', null, [h(first.value ? One : Two)])),
      () => page.querySelector('button')!.click(),
      () => void (first.value = false),
      () => void (first.value = true),
    ]
  },
  'hooks of three levels': () => (kit) => {
    const { make, ref, h, hooks, say } = kit
    const n = ref(0)
    const Inner = make(['n'], (props) => {
      hooks('inner')

      return () => (say('inner render'), h('b', null, [String(props.n)]))
    })
    const Middle = make(['n'], (props) => {
      hooks('middle')

      return () => (say('middle render'), [h(Inner, { n: props.n }), h(Inner, { n: 'same' })])
    })

    return [
      make([], () => {
        hooks('outer')

        return () => (say('outer render'), h('div', null, [n.value < 2 ? h(Middle, { n: n.value }) : 'gone']))
      }),
      () => void n.value++,
      () => void n.value++,
    ]
  },
  'what a component shows from its parent': (page) => (kit) => {
    const { make, ref, h, say } = kit
    const Counter = counter(kit)
    const n = ref(0)
    const Box = make([], (_props, { slots }) => () => {
      say('box render')

      return h('section', null, [slots.default?.()])
    })

    return [
      make([], () => () => h('div', null, [h(Box, null, [String(n.value), h(Counter)]), h(Box, null, ['same'])])),
      () => page.querySelector('button')!.click(),
      () => void n.value++,
    ]
  },
  'watch() and computed() on a prop': () => (kit) => {
    const { make, ref, h, say, watch, computed, watchEffect } = kit
    const n = ref(1)
    const Child = make(['n'], (props) => {
      const double = computed(() => (props.n as number) * 2)
      const last = ref('')
      watch(
        () => props.n,
        (now, before) => {
          say(`watch ${String(before)} -> ${String(now)}`)
          last.value = `was ${String(before)}`
        },
      )
      watch(double, (now) => say(`double ${now}`), { flush: 'post' })
      watchEffect(() => say(`effect ${String(props.n)}`))

      return () => (say('render'), h('p', null, [`${double.value} ${last.value}`]))
    })

    return [make([], () => () => h(Child, { n: n.value })), () => void n.value++, () => void (n.value += 0), () => void n.value++]
  },
  'a child tells its parent in a watcher': () => (kit) => {
    const { make, ref, h, say, watch, hooks } = kit
    const n = ref(1)
    const Child = make(['n'], (props, { emit }) => {
      hooks('child')
      watch(
        () => props.n,
        () => emit('told', (props.n as number) * 10),
      )

      return () => (say('child render'), h('i', null, [String(props.n)]))
    })

    return [
      make([], () => {
        const told = ref(0)
        hooks('parent')

        return () => (
          say('parent render'), h('div', null, [String(told.value), h(Child, { n: n.value, onTold: (value: number) => (told.value = value) })])
        )
      }),
      () => void n.value++,
      () => void n.value++,
    ]
  },
  'writes in each hook': () => (kit) => {
    const { make, ref, h, say, onBeforeMount, onMounted, onBeforeUpdate, onUpdated, watch } = kit
    const n = ref(0)

    return [
      make([], () => {
        const [a, b, c, d] = [ref(0), ref(0), ref(0), ref(0)]
        a.value++
        onBeforeMount(() => void a.value++)
        onMounted(() => void b.value++)
        onBeforeUpdate(() => void c.value++)
        onUpdated(() => {
          say('updated')
          if (d.value < 3) d.value++
        })
        watch([a, b, c, d], (now) => say(`watch ${now.join()}`))

        return () => (say('render'), h('p', null, [[n, a, b, c, d].map((one) => one.value).join()]))
      }),
      () => void n.value++,
    ]
  },
  'a watcher that corrects what it follows': () => (kit) => {
    const { make, ref, h, say, watch } = kit
    const [n, m, s] = [ref(1), ref(1), ref(1)]

    return [
      make([], () => {
        for (const [one, flush] of [[n, 'pre'], [m, 'post'], [s, 'sync']] as const) {
          watch(
            one,
            (now, before, onCleanup) => {
              say(`${flush} ${String(before)} -> ${now}`)
              onCleanup(() => say(`${flush} cleanup ${now}`))
              if (now > 5) one.value = now - 3
            },
            { flush, immediate: true },
          )
        }

        return () => (say('render'), h('p', null, [`${n.value} ${m.value} ${s.value}`]))
      }),
      () => void (n.value = 12),
      () => void (m.value = 12),
      () => void (s.value = 12),
      () => void [n, m, s].map((one) => one.value++),
    ]
  },
  'what follows a value of a row that goes': () => (kit) => {
    const { make, ref, h, say, watch, watchEffect, computed } = kit
    const items = ref<Record<string, { name: string }>>({ a: { name: 'A' }, b: { name: 'B' } })
    const Row = make(['id'], (props) => {
      const name = (): string => items.value[props.id as string]!.name
      const shout = computed(() => name().toUpperCase())
      watch(name, (now) => say(`watch ${now}`))
      watchEffect(() => say(`effect ${name()}`))

      return () => h('li', null, [name(), shout.value])
    })

    return [
      make([], () => () => h('ul', null, Object.keys(items.value).map((id) => h(Row, { id, key: id })))),
      () => void (items.value.b!.name = 'C'),
      () => void delete items.value.a,
      () => void (items.value = { c: { name: 'D' } }),
    ]
  },
  'what a component started ends with it': () => (kit) => {
    const { make, ref, h, say, watch, watchEffect, effectScope, onScopeDispose, computed } = kit
    const [n, open] = [ref(0), ref(true)]
    let stop = (): void => {}
    const Child = make([], () => {
      watch(n, () => say('watch'))
      watch(n, () => say('sync'), { flush: 'sync' })
      watchEffect((onCleanup) => {
        say(`effect ${n.value}`)
        onCleanup(() => say('effect ends'))
      })
      onScopeDispose(() => say('scope ends'))
      effectScope().run(() => watch(n, () => say('in scope')))
      const detached = effectScope(true)
      detached.run(() => watch(n, () => say('detached')))
      stop = () => detached.stop()
      const odd = computed(() => n.value % 2)

      return () => (say('render'), h('p', null, [String(odd.value)]))
    })

    return [
      make([], () => () => h('div', null, [open.value ? h(Child) : 'closed'])),
      () => void n.value++,
      () => void (n.value += 2),
      () => void (open.value = false),
      () => void n.value++,
      () => stop(),
      () => void n.value++,
    ]
  },
  'provide() and inject() over a component between': () => (kit) => {
    const { make, ref, h, provide, inject, say } = kit
    const [n, m] = [ref(0), ref(0)]
    const Reader = make([], () => {
      const value = inject<Ref<number>>('value')!

      return () => (say('reader render'), h('b', null, [String(value.value), String(inject('none', 'nothing'))]))
    })
    const Between = make([], () => {
      const outer = inject<Ref<number>>('value')!
      if (m.value === 0) provide('value', ref('own'))

      return () => (say('between render'), h('p', null, [String(outer.value), h(Reader)]))
    })

    return [
      make([], () => {
        provide('value', n)

        return () => h('div', null, [String(inject('value', 'not here')), h(Between, { key: m.value })])
      }),
      () => void n.value++,
      () => void m.value++,
      () => void n.value++,
    ]
  },
  'refs of elements': () => (kit) => {
    const { make, ref, h, say, onMounted, onUpdated, watch } = kit
    const [open, n] = [ref(true), ref(0)]

    return [
      make([], () => {
        const box = ref<Element | null>(null)
        const row = ref<Element | null>(null)
        const told = (): string => `${box.value?.localName ?? 'none'} ${row.value?.textContent ?? 'none'}`
        onMounted(() => say(`mounted ${told()}`))
        onUpdated(() => say(`updated ${told()}`))
        watch(row, () => say(`watch ${told()}`), { flush: 'post' })

        return () => h('div', { ref: box }, [open.value ? h('p', { ref: row }, [String(n.value)]) : null])
      }),
      () => void n.value++,
      () => void (open.value = false),
      () => void (open.value = true),
    ]
  },
  'every kind of child in one place': () => (kit) => {
    const { make, ref, h } = kit
    const Counter = counter(kit)
    const at = ref(0)
    const kinds = [
      () => 'text',
      () => 7,
      () => null,
      () => h('p', null, ['p']),
      () => h('b', null, ['b']),
      () => [h('i'), 'list'],
      () => [],
      () => h(Counter),
      () => [h(Counter)],
      () => '',
      () => false,
      () => h('p', { title: 'other' }, []),
    ]

    return [
      make([], () => () => h('div', null, ['before', kinds[at.value % kinds.length]!(), h('i')])),
      ...kinds.map(() => () => void at.value++),
      ...kinds.map(() => () => void (at.value += 5)),
    ]
  },
  'a component that is only text, a list or nothing': () => (kit) => {
    const { make, ref, h } = kit
    const at = ref(0)
    const Child = make([], () => () => [null, 'text', [h('i'), h('b')], [], h('p')][at.value % 5])

    return [
      make([], () => () => h('div', null, [h(Child), h('hr'), h(Child)])),
      ...Array.from({ length: 5 }, () => () => void at.value++),
      () => void (at.value += 2),
    ]
  },
  'an input that the user changes': (page) => (kit) => {
    const { make, ref, h } = kit
    const n = ref(0)
    const input = (): HTMLInputElement => page.querySelector('input')!
    const box = (): HTMLInputElement => page.querySelectorAll('input')[1]!
    const told = (): void => kit.say(`${input().value} ${box().checked}`)

    return [
      make([], () => {
        kit.onMounted(told)
        kit.onUpdated(told)

        return () => h('p', { title: String(n.value) }, [h('input', { value: 'kept' }), h('input', { type: 'checkbox', checked: true })])
      }),
      () => {
        input().value = 'typed'
        box().checked = false
        n.value++
      },
    ]
  },
  'what the page shows when a hook runs': (page) => (kit) => {
    const { make, ref, h, say } = kit
    const first = ref(true)
    const child = (name: string): unknown =>
      make([], () => {
        for (const hook of HOOKS) kit[hook](() => say(`${name} ${hook}, the page shows ${page.textContent}`))

        return () => h('b', null, [name])
      })
    const [One, Two] = [child('one'), child('two')]

    return [
      make([], () => () => h('div', null, [h(first.value ? One : Two), first.value ? null : h(Two), h(One)])),
      () => void (first.value = false),
      () => void (first.value = true),
    ]
  },
  'watchers run before the render of their component, also below another one': () => (kit) => {
    const { make, ref, h, say, watch, watchEffect } = kit
    const n = ref(0)
    const level = (name: string, below: unknown): unknown =>
      make([], () => {
        const seen = ref(0)
        watch(n, (now) => {
          say(`${name} watch ${now}`)
          seen.value = now
        })
        watchEffect(() => say(`${name} effect ${n.value}`))
        watch(n, () => say(`${name} post`), { flush: 'post' })

        return () => (say(`${name} render`), h('p', null, [`${n.value} ${seen.value}`, below ? h(below, { n: n.value }) : null]))
      })

    return [level('outer', level('middle', level('inner', null))), () => void n.value++, () => void (n.value += 2)]
  },
  'a watcher takes its own component away': () => (kit) => {
    const { make, ref, h, say, watch, hooks } = kit
    const [n, open] = [ref(0), ref(true)]
    const Child = make([], () => {
      hooks('child')
      watch(n, () => {
        say('watch')
        open.value = false
      })
      watch(n, () => say('second watch'))

      return () => (say('child render'), h('i', null, [String(n.value)]))
    })

    return [make([], () => () => (say('render'), h('p', null, [open.value ? h(Child) : 'closed']))), () => void n.value++, () => void n.value++]
  },
  'rows that each tell the next one': () => (kit) => {
    const { make, ref, h, watch, say } = kit
    const values = Array.from({ length: 80 }, () => ref(0))
    const Row = make(['at'], (props) => {
      const [own, next] = [values[props.at as number]!, values[(props.at as number) + 1]]
      watch(own, (now) => {
        if (next) next.value = now
      })

      return () => (say(`row ${String(props.at)}`), h('li', null, [String(own.value)]))
    })

    return [
      make([], () => () => h('ul', null, values.map((_, at) => h(Row, { at, key: at })))),
      () => void values[0]!.value++,
      () => void (values[40]!.value = 7),
    ]
  },
  'emit finds the handler in each spelling, a list of them, and one for the first time': (page) => ({ make, h, say }) => {
    const names = ['my-event', 'myEvent', 'save', 'close', 'update:some-value']
    const Child = make([], (_props, { emit }) => () =>
      h('p', null, names.map((name) => h('button', { onClick: () => emit(name, 1, 2) }, [name]))))
    const press = (at: number) => () => page.querySelectorAll('button')[at]!.click()

    return [
      make([], () => () =>
        h(Child, {
          onMyEvent: (...given: unknown[]) => say(`my ${given}`),
          onSave: [() => say('save'), null, () => say('and more')],
          onSaveOnce: () => say('save, once'),
          onCloseOnce: [() => say('close, once'), () => say('and then')],
          'onUpdate:someValue': (value: unknown) => say(`some ${value}`),
        })),
      ...[0, 1, 2, 2, 3, 3, 4].map(press),
    ]
  },
  'handlers of an element: lists, options in the name, and a stop for the rest': (page) => ({ make, h, ref, say }) => {
    const n = ref(0)
    const press = () => page.querySelector('button')!.click()
    const type = () => page.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }))

    return [
      make([], () => () =>
        h('div', { onClick: () => say('outer'), onClickCapture: () => say('capture'), onClickCaptureOnce: () => say('capture, once') }, [
          h('button', { onClick: [() => say(`first ${n.value}`), undefined, () => say('second')], onClickOnce: () => say(`once ${n.value}`) }, [String(n.value)]),
          h('input', {
            onInputPassive: () => say('input'),
            onInputOnce: [() => say('once'), (event: Event) => event.stopImmediatePropagation(), () => say('never')],
          }),
        ])),
      press,
      () => void n.value++,
      press,
      type,
      type,
    ]
  },
  'a watcher with `once`': () => ({ make, h, ref, watch, say }) => {
    const n = ref(0)
    const tell = (name: string) => (now: unknown, before: unknown, onCleanup: (end: () => void) => void) => {
      say(`${name} ${before} to ${now}`)
      onCleanup(() => say(`${name} ends`))
    }

    return [
      make([], () => {
        watch(n, tell('once'), { once: true })
        watch(n, tell('at once, once'), { once: true, immediate: true })
        watch([n, () => n.value > 1], tell('sync, once'), { once: true, flush: 'sync' })
        watch(n, tell('each'))

        return () => h('p', null, [String(n.value)])
      }),
      () => void n.value++,
      () => void n.value++,
    ]
  },
  'a prop that is given or declared with dashes': () => ({ make, h, ref }) => {
    const n = ref(1)
    const shown = (props: Props): string => JSON.stringify([props.myProp, props.isOn, props['my-prop'], 'my-prop' in props])
    const Listed = make(['my-prop', 'isOn'], (props) => () => h('i', null, [shown(props)]))

    return [
      make([], () => () => h('div', null, [
        h(Listed, { 'my-prop': n.value, 'is-on': n.value > 1 }),
        h(Listed, { myProp: n.value, ...(n.value > 1 ? { 'is-on': 'yes' } : {}) }),
      ])),
      () => void n.value++,
      () => void (n.value = 1),
    ]
  },
  '`data-` attributes say true and false, and a select without a value shows none': (page) => ({ make, h, ref }) => {
    const on = ref<boolean | null>(true)
    const chosen = ref<string | null | undefined>('b')
    const options = () => ['a', 'b', 'c'].map((value) => h('option', { value, key: value }, [value]))

    return [
      make([], () => () => h('div', { 'data-on': on.value, 'aria-busy': on.value }, [
        h('select', { value: chosen.value }, options()),
        h('select', { value: null }, options()),
        h('select', { value: chosen.value }, [h('option', { value: '', key: '' }, ['none']), ...options()]),
        h('select', null, options()),
      ])),
      () => void (on.value = false),
      () => void (on.value = null),
      () => {
        for (const select of page.querySelectorAll('select')) select.value = 'c'
      },
      () => void (chosen.value = null),
      () => void (chosen.value = 'a'),
      () => void (chosen.value = undefined),
    ]
  },
  'a scope ends its watchers, then its callbacks, then the scopes in it': () => ({ make, h, ref, effectScope, onScopeDispose, watchEffect, say }) => {
    const isOn = ref(true)
    const follow = (name: string) => watchEffect((onCleanup) => onCleanup(() => say(`${name}, a watcher`)))
    const Scoped = make([], () => {
      onScopeDispose(() => say('component, a callback'))
      effectScope().run(() => {
        onScopeDispose(() => say('inner, a callback'))
        effectScope().run(() => onScopeDispose(() => say('innermost')))
        follow('inner')
      })
      follow('component')

      return () => h('i', null, ['scoped'])
    })

    return [make([], () => () => h('div', null, isOn.value ? [h(Scoped)] : [])), () => void (isOn.value = false)]
  },
}

/** What stays different, by the name of the page. The docs say it in the table of the differences from Vue. */
const differences: Record<string, Difference[]> = {
  'a list without keys goes on by its places': [
    {
      why: 'what goes leaves the list before the others render',
      vue: [
        'counter onBeforeUpdate',
        'counter render',
        'counter onBeforeUnmount',
        'counter onBeforeUnmount',
        'counter onUpdated',
        'counter onUnmounted',
        'counter onUnmounted',
      ],
      here: [
        'counter onBeforeUnmount',
        'counter onBeforeUnmount',
        'counter onBeforeUpdate',
        'counter render',
        'counter onUnmounted',
        'counter onUnmounted',
        'counter onUpdated',
      ],
    },
  ],
  'what the page shows when a hook runs': [
    {
      why: 'at each place the old component goes and the new one comes, then the next place has its turn',
      vue: [
        'two onBeforeUnmount, the page shows twoone',
        'one onBeforeMount, the page shows one',
        'two onUnmounted, the page shows oneone',
        'two onUnmounted, the page shows oneone',
        'one onMounted, the page shows oneone',
      ],
      here: [
        'one onBeforeMount, the page shows twoone',
        'two onBeforeUnmount, the page shows onetwoone',
        'two onUnmounted, the page shows oneone',
        'one onMounted, the page shows oneone',
        'two onUnmounted, the page shows oneone',
      ],
    },
    {
      why: 'a component that goes with its parent leaves the page at once, not with all of it',
      vue: ['one onBeforeUnmount, the page shows oneone', 'one onBeforeUnmount, the page shows oneone'],
      here: ['one onBeforeUnmount, the page shows oneone', 'one onBeforeUnmount, the page shows one'],
    },
  ],
}

/** Each page, how one side opens it, and what stays different there. */
export const instancePages = Object.entries(pages).map(
  ([name, page]) => [name, (side: Side): Steps => page(side.page)(kitOf(side)), differences[name] ?? []] as const,
)
