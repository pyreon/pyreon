/**
 * The first value of a `<select value>` is its default: the option has the
 * `selected` attribute, in the server's HTML and after a mount in the browser.
 * Later values only change what is selected. `form.reset()` and the engines are
 * in `select-default.browser.test.tsx`.
 */
import { For, h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { hydrateRoot, mount, trackSelectOptions } from '../index'

trackSelectOptions()

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
  document.body.innerHTML = ''
})

const page = (html = ''): HTMLElement => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = html

  return el
}

const show = (vnode: VNodeChild): HTMLElement => {
  const el = page()
  ends.push(mount(vnode, el))

  return el
}

/** The options with the attribute, and what is selected. */
const state = (el: HTMLElement): [string[], string[]] => {
  const options = [...el.querySelectorAll('option')]
  const names = (list: HTMLOptionElement[]) => list.map((o) => o.value)

  return [
    names(options.filter((o) => o.hasAttribute('selected'))),
    names(options.filter((o) => o.selected)),
  ]
}

const option = (value: string, props = {}) => h('option', { value, ...props }, value)
const abc = () => ['a', 'b', 'c'].map((value) => option(value))
const tick = () => new Promise((done) => setTimeout(done, 0))

describe('the default of a <select value>', () => {
  const cases: [string, () => VNodeChild, string[]][] = [
    ['a value', () => h('select', { value: 'b' }, abc()), ['b']],
    ['an accessor', () => h('select', { value: () => 'b' }, abc()), ['b']],
    ['an empty value', () => h('select', { value: '' }, option(''), option('b')), ['']],
    [
      'options in groups',
      () =>
        h(
          'select',
          { value: 'b' },
          h('optgroup', { label: 'g' }, option('a')),
          h('optgroup', { label: 'h' }, option('b')),
        ),
      ['b'],
    ],
    [
      'a list of options',
      () =>
        h(
          'select',
          { value: 'b' },
          h(For, {
            each: () => ['a', 'b'],
            by: (o: string) => o,
            children: (o: string) => option(o),
          }),
        ),
      ['b'],
    ],
    [
      'one value of a `multiple` one',
      () => h('select', { multiple: true, value: 'b' }, abc()),
      ['b'],
    ],
    [
      'another option with its own `selected`',
      () => h('select', { value: 'b' }, option('a', { selected: true }), option('b')),
      ['a', 'b'],
    ],
  ]

  it.each(cases)('%s: the same option as on the server', async (_name, view, marked) => {
    const server = page(await renderToString(h('div', null, view())))
    expect(state(server)[0]).toEqual(marked)
    expect(state(show(view()))[0]).toEqual(marked)
  })

  it.each([
    ['no value', () => h('select', { value: null }, abc())],
    ['a value without an option', () => h('select', { value: 'z' }, abc())],
    ['an empty value without an option', () => h('select', { value: '' }, abc())],
    ['an empty value before there are options', () => h('select', { value: '' })],
    [
      'an option that says `selected={false}`',
      () => h('select', { value: 'b' }, option('a'), option('b', { selected: false })),
    ],
  ])('%s: no option gets the attribute', async (_name, view) => {
    // The first line shows that the select is one that marks.
    expect(state(show(h('select', { value: 'a' }, abc())))[0]).toEqual(['a'])
    expect(state(page(await renderToString(h('div', null, view()))))[0]).toEqual([])
    expect(state(show(view()))[0]).toEqual([])
  })

  it('later values change only what is selected', () => {
    const value = signal('b')
    const el = show(h('select', { value: () => value() }, abc()))
    value.set('c')
    expect(state(el)).toEqual([['b'], ['c']])
  })

  it('the first value may come after the mount', () => {
    const value = signal<string | null>(null)
    const el = show(h('select', { value: () => value() }, abc()))
    value.set('b')
    value.set('c')
    expect(state(el)).toEqual([['b'], ['c']])
  })

  const late = (value: () => string, names: () => string[]) =>
    h(
      'select',
      { value },
      h(For, { each: names, by: (o: string) => o, children: (o: string) => option(o) }),
    )

  it('an option that comes later is the default too', async () => {
    const names = signal(['a'])
    const el = show(late(() => 'b', names))
    names.set(['a', 'b', 'c'])
    await tick()
    expect(state(el)).toEqual([['b'], ['b']])
  })

  it('also when the same value is written again before the option comes', async () => {
    const names = signal<string[]>([])
    const form = signal({ country: 'b', city: '' })
    const el = show(late(() => form().country, names))
    form.set({ country: 'b', city: 'x' })
    names.set(['a', 'b', 'c'])
    await tick()
    expect(state(el)).toEqual([['b'], ['b']])
  })

  it('but not a second value that is written again', async () => {
    const names = signal<string[]>([])
    const form = signal({ country: 'b', city: '' })
    const el = show(late(() => form().country, names))
    form.set({ country: 'c', city: '' })
    form.set({ country: 'c', city: 'x' })
    names.set(['a', 'b', 'c'])
    await tick()
    expect(state(el)).toEqual([[], ['c']])
  })

  it('and not the first value once the user has chosen', async () => {
    const names = signal(['a'])
    const form = signal({ country: 'b', city: '' })
    const el = show(late(() => form().country, names))
    el.querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }))
    names.set(['a', 'b', 'c'])
    await tick()
    form.set({ country: 'b', city: 'x' })
    expect(state(el)).toEqual([[], ['b']])
  })

  it('but not the option of a second value, and not after a choice of the user', async () => {
    const names = signal(['a'])
    const value = signal('b')
    const second = show(late(value, names))
    const chosen = show(late(() => 'b', names))
    const first = show(late(() => 'b', names))
    value.set('c')
    chosen.querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }))
    names.set(['a', 'b', 'c'])
    await tick()
    expect([state(first)[0], state(second)[0], state(chosen)[0]]).toEqual([['b'], [], []])
  })

  it('hydration writes no attribute to the options of the server', async () => {
    const view = (value: string) => h('div', null, h('select', { value }, abc()))
    const el = page(await renderToString(view('b')))
    ends.push(hydrateRoot(el, view('c')))
    expect(state(el)).toEqual([['b'], ['c']])
    // The same select, made in the browser.
    expect(state(show(view('c')))).toEqual([['c'], ['c']])
  })
})

it('an <option selected> has the attribute in every DOM', () => {
  const on = signal(true)
  const el = show(h('select', null, option('a'), option('b', { selected: () => on() })))
  expect(state(el)).toEqual([['b'], ['b']])
  on.set(false)
  expect(state(el)[0]).toEqual(['b'])
})
