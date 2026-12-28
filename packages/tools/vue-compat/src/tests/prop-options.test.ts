// Vue parity (#5061): the `props` option of defineComponent applies `default`
// (a value or a factory, once per instance) and Boolean casting, and warns in
// development for `required`, `type` and `validator`. It used to separate
// declared names from `attrs` and nothing else, and the array form declared
// the names "0", "1", … instead of the listed ones.
// Every case mounts through the real compat JSX runtime.
import { _rp } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { defineComponent, type PropType, ref } from '../index'
import { jsx } from '../jsx-runtime'

function container(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

function warnings(run: () => void): string[] {
  const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    run()
    return spy.mock.calls.map((c) => String(c[0]))
  } finally {
    spy.mockRestore()
  }
}

describe('defineComponent props option — defaults and Boolean casting', () => {
  it('a value default applies when the prop is absent or undefined', () => {
    const seen: unknown[] = []
    const Comp = defineComponent<{ size?: string }>({
      props: { size: { type: String, default: 'md' } },
      setup(props) {
        seen.push(props.size)
        return () => jsx('span', { children: () => props.size })
      },
    })
    const els = [container(), container(), container()]
    const u1 = mount(jsx(Comp as never, {}), els[0]!)
    const u2 = mount(jsx(Comp as never, { size: undefined }), els[1]!)
    const u3 = mount(jsx(Comp as never, { size: 'lg' }), els[2]!)
    expect(seen).toEqual(['md', 'md', 'lg'])
    expect(els.map((el) => el.textContent)).toEqual(['md', 'md', 'lg'])
    u1()
    u2()
    u3()
  })

  it('a factory default runs once per instance, with the raw props', () => {
    let calls = 0
    const lists: unknown[] = []
    const Comp = defineComponent<{ items?: string[]; label?: string }>({
      props: {
        items: {
          type: Array,
          default: (raw: Record<string, unknown>) => {
            calls++
            return [String(raw.label)]
          },
        },
        label: String,
      },
      setup(props) {
        lists.push(props.items, props.items)
        return null
      },
    })
    const el = container()
    const u1 = mount(jsx(Comp as never, { label: 'a' }), el)
    const u2 = mount(jsx(Comp as never, { label: 'b' }), el)
    expect(calls).toBe(2)
    expect(lists[0]).toBe(lists[1])
    expect(lists[0]).toEqual(['a'])
    expect(lists[2]).toEqual(['b'])
    expect(lists[0]).not.toBe(lists[2])
    u1()
    u2()
  })

  it('a Function-typed default is the value itself, not a factory', () => {
    const fallback = () => 'fallback'
    let got: unknown
    const Comp = defineComponent<{ format?: () => string }>({
      props: { format: { type: Function, default: fallback } },
      setup(props) {
        got = props.format
        return null
      },
    })
    const u = mount(jsx(Comp as never, {}), container())
    expect(got).toBe(fallback)
    u()
  })

  it('Boolean casting: absent is false, empty string is true, true stays true', () => {
    const seen: unknown[] = []
    const Comp = defineComponent<{ flag?: boolean }>({
      props: { flag: Boolean },
      setup(props) {
        seen.push(props.flag)
        return null
      },
    })
    const el = container()
    const us = [
      mount(jsx(Comp as never, {}), el),
      mount(jsx(Comp as never, { flag: '' }), el),
      mount(jsx(Comp as never, { flag: true }), el),
    ]
    expect(seen).toEqual([false, true, true])
    for (const u of us) u()
  })

  it('String before Boolean keeps an empty string', () => {
    let got: unknown
    const Comp = defineComponent<{ v?: string | boolean }>({
      props: { v: [String, Boolean] },
      setup(props) {
        got = props.v
        return null
      },
    })
    const u = mount(jsx(Comp as never, { v: '' }), container())
    expect(got).toBe('')
    u()
  })

  it('a reactive prop the parent passes later replaces the default', () => {
    const size = signal<string | undefined>(undefined)
    const Comp = defineComponent<{ size?: string }>({
      props: { size: { type: String, default: 'md' } },
      setup(props) {
        return () => jsx('span', { children: () => props.size })
      },
    })
    const el = container()
    const u = mount(jsx(Comp as never, { size: _rp(() => size()) }), el)
    expect(el.textContent).toBe('md')
    size.set('lg')
    expect(el.textContent).toBe('lg')
    size.set(undefined)
    expect(el.textContent).toBe('md')
    u()
  })

  it('undeclared props and children still read through', () => {
    let props: Record<string, unknown> = {}
    const Comp = defineComponent({
      props: { size: { default: 'md' } },
      setup(p) {
        props = p as Record<string, unknown>
        return null
      },
    })
    const u = mount(jsx(Comp as never, { role: 'note', children: 'kid' }), container())
    expect(props.role).toBe('note')
    expect(props.children).toBe('kid')
    expect(Object.keys(props).sort()).toEqual(['children', 'role', 'size'])
    u()
  })

  it('a PropType cast is accepted as a type, as in Vue', () => {
    let got: unknown
    const Comp = defineComponent<{ tags?: string[] }>({
      props: { tags: { type: Array as PropType<string[]>, default: () => ['a'] } },
      setup(props) {
        got = props.tags
        return null
      },
    })
    const u = mount(jsx(Comp as never, {}), container())
    expect(got).toEqual(['a'])
    u()
  })

  it('the array form declares the listed names', () => {
    let attrs: Record<string, unknown> = {}
    const Comp = defineComponent({
      props: ['title'],
      setup(_p, ctx) {
        attrs = ctx.attrs
        return null
      },
    })
    const u = mount(jsx(Comp as never, { title: 't', role: 'r' }), container())
    expect(attrs).toEqual({ role: 'r' })
    u()
  })
})

describe('defineComponent props option — development warnings', () => {
  const mountWith = (Comp: unknown, props: Record<string, unknown>) => {
    const u = mount(jsx(Comp as never, props), container())
    u()
  }

  it('null in the list of types allows null, also for a required prop', () => {
    const Comp = defineComponent({ name: 'Card', props: { id: { type: [String, null], required: true } }, setup: () => null })
    expect(warnings(() => mountWith(Comp, { id: null }))).toEqual([])
    expect(warnings(() => mountWith(Comp, { id: 'a' }))).toEqual([])
    expect(warnings(() => mountWith(Comp, { id: 5 }))).toEqual([expect.stringContaining('expected String | null, got Number')])
    expect(warnings(() => mountWith(Comp, {}))).toEqual([expect.stringContaining('missing required prop "id"')])
  })

  it('warns for a missing required prop', () => {
    const Comp = defineComponent({ name: 'Card', props: { id: { type: String, required: true } }, setup: () => null })
    const w = warnings(() => mountWith(Comp, {}))
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('[Pyreon]')
    expect(w[0]).toContain('missing required prop "id" in <Card>')
    expect(warnings(() => mountWith(Comp, { id: 'x' }))).toEqual([])
  })

  it('a default satisfies required', () => {
    const Comp = defineComponent({ props: { id: { required: true, default: 'x' } }, setup: () => null })
    expect(warnings(() => mountWith(Comp, {}))).toEqual([])
  })

  it('warns for a type mismatch, including class types', () => {
    const Comp = defineComponent({ props: { n: Number, when: Date, tags: Array }, setup: () => null })
    const w = warnings(() => mountWith(Comp, { n: '1', when: new Date(), tags: 'a' }))
    expect(w).toHaveLength(2)
    expect(w[0]).toContain('invalid prop "n": expected Number, got String')
    expect(w[1]).toContain('invalid prop "tags": expected Array, got String')
    expect(warnings(() => mountWith(Comp, { n: 1, when: new Date(), tags: [] }))).toEqual([])
  })

  it('warns when the validator returns false', () => {
    const Comp = defineComponent({
      props: { size: { type: String, validator: (v: unknown) => v === 'sm' || v === 'md' } },
      setup: () => null,
    })
    const w = warnings(() => mountWith(Comp, { size: 'xl' }))
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('invalid prop "size": its validator returned false for xl')
    expect(warnings(() => mountWith(Comp, { size: 'sm' }))).toEqual([])
  })
})

describe('defineComponent props option — per-instance defaults and Vue casting (review)', () => {
  const tick = () => new Promise<void>((r) => setTimeout(r, 0))

  it("a factory default survives the component's own re-renders: one call, one object", async () => {
    let calls = 0
    const seen: unknown[] = []
    let bump = () => {}
    const Comp = defineComponent<{ opts?: Record<string, unknown> }>({
      props: {
        opts: {
          type: Object,
          default: () => {
            calls++
            return {}
          },
        },
      },
      setup(props) {
        const n = ref(0)
        bump = () => {
          n.value++
        }
        seen.push(props.opts)

        return () => jsx('i', { children: String(n.value) })
      },
    })
    const el = container()
    const unmount = mount(jsx(Comp as never, {}), el)
    for (let i = 0; i < 3; i++) {
      bump()
      await tick()
    }
    expect(el.textContent).toBe('3')
    expect(seen.length).toBe(4)
    expect(calls).toBe(1)
    expect(new Set(seen).size).toBe(1)
    unmount()
  })

  it('a factory default runs again when a parent re-render recreates the child (the documented limitation)', async () => {
    let calls = 0
    const seen: unknown[] = []
    let bumpParent = () => {}
    const Child = defineComponent<{ opts?: Record<string, unknown> }>({
      props: {
        opts: {
          type: Object,
          default: () => {
            calls++
            return {}
          },
        },
      },
      setup(props) {
        seen.push(props.opts)

        return () => jsx('i', { children: 'c' })
      },
    })
    const Parent = defineComponent({
      setup() {
        const n = ref(0)
        bumpParent = () => {
          n.value++
        }

        return () => jsx('div', { children: [String(n.value), jsx(Child as never, {})] })
      },
    })
    const el = container()
    const unmount = mount(jsx(Parent as never, {}), el)
    for (let i = 0; i < 2; i++) {
      bumpParent()
      await tick()
    }
    expect(el.textContent).toBe('2c')
    // the child is a new instance on each parent re-render: a new default object each time
    expect(calls).toBe(3)
    expect(new Set(seen).size).toBe(3)
    unmount()
  })

  it("a mutated array default keeps its mutation across the component's own re-render", async () => {
    const Comp = defineComponent<{ tags?: string[] }>({
      props: { tags: { type: Array, default: () => ['a'] } },
      setup(props) {
        const count = ref(0)
        return () =>
          jsx('button', {
            onClick: () => {
              props.tags!.push('x')
              count.value++
            },
            children: `${props.tags!.join(',')}${count.value}`,
          })
      },
    })
    const el = container()
    const unmount = mount(jsx(Comp as never, {}), el)
    expect(el.textContent).toBe('a0')
    el.querySelector('button')!.click()
    await tick()
    expect(el.textContent).toBe('a,x1')
    unmount()
  })

  it('Boolean casting as in Vue: the hyphenated name is true; a passed undefined is not false', () => {
    const seen: Record<string, unknown>[] = []
    const Comp = defineComponent<{ disabled?: boolean; ariaHidden?: boolean; on?: boolean }>({
      props: { disabled: Boolean, ariaHidden: Boolean, on: { type: Boolean, default: true } },
      setup(props) {
        seen.push({ disabled: props.disabled, ariaHidden: props.ariaHidden, on: props.on })
        return null
      },
    })
    const el = container()
    const us = [
      mount(jsx(Comp as never, { disabled: 'disabled', ariaHidden: 'aria-hidden' }), el),
      mount(jsx(Comp as never, { disabled: undefined, on: undefined }), el),
      mount(jsx(Comp as never, {}), el),
    ]
    expect(seen).toEqual([
      { disabled: true, ariaHidden: true, on: true },
      { disabled: undefined, ariaHidden: false, on: true },
      { disabled: false, ariaHidden: false, on: true },
    ])
    for (const u of us) u()
  })

  it('symbol keys read through', () => {
    const key = Symbol('k')
    let got: unknown
    const Comp = defineComponent<{ size?: string }>({
      props: { size: { type: String, default: 'md' } },
      setup(props) {
        got = (props as Record<symbol, unknown>)[key]
        return null
      },
    })
    const unmount = mount(jsx(Comp as never, { [key]: 1 } as never), container())
    expect(got).toBe(1)
    unmount()
  })
})
