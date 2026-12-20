// Vue parity (#5061): the `props` option of defineComponent applies `default`
// (a value or a factory, once per instance) and Boolean casting, and warns in
// development for `required`, `type` and `validator`. It used to separate
// declared names from `attrs` and nothing else, and the array form declared
// the names "0", "1", … instead of the listed ones.
// Every case mounts through the real compat JSX runtime.
import { _rp } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { defineComponent, type PropType } from '../index'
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
        attrs = ctx!.attrs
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
