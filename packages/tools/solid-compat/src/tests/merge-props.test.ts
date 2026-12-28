/** `mergeProps`: the same calls on solid-js 1.9.21 and on this layer. */
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

type Api = Pick<typeof Solid, 'createRoot' | 'createSignal' | 'mergeProps'>

const named = {
  first: 'ann',
  get name() {
    return `${this.first}!`
  },
}

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  it.each<[string, (merge: (...sources: unknown[]) => object) => object, object]>([
    ['the last one counts', (merge) => merge({ a: 1, b: 1 }, { a: 2 }, { a: 3, c: 3 }), { a: 3, b: 1, c: 3 }],
    ['`undefined` leaves the default', (merge) => merge({ size: 'm' }, { size: undefined }), { size: 'm' }],
    ['`null` does not', (merge) => merge({ size: 'm' }, { size: null }), { size: null }],
    ['a getter without a value leaves it too', (merge) => merge({ size: 'm' }, { get size() { return undefined } }), { size: 'm' }],
    ['nothing is an empty source', (merge) => merge(null, { a: 1 }, undefined, false), { a: 1 }],
    ['a function gives its props', (merge) => merge({ a: 1, b: 1 }, () => ({ b: 2, c: undefined })), { a: 1, b: 2 }],
    ['a getter reads its own object', (merge) => merge({}, named, { first: 'bob' }), { first: 'bob', name: 'ann!' }],
  ])('%s', (_case, make, expected) => {
    api.createRoot((dispose) => {
      expect({ ...make(api.mergeProps as (...sources: unknown[]) => object) }).toEqual(expected)
      dispose()
    })
  })

  it('a default holds while a live prop is `undefined`, over any number of sources', () => {
    api.createRoot((dispose) => {
      const [size, setSize] = api.createSignal<string>()
      const [wide, setWide] = api.createSignal<string>()
      const props = api.mergeProps(
        { size: 'm' },
        { get size() { return size() } },
        { get size() { return wide() } },
      )
      expect(props.size).toBe('m')
      setSize('s')
      expect(props.size).toBe('s')
      setWide('l')
      expect(props.size).toBe('l')
      setWide(undefined)
      setSize(undefined)
      expect(props.size).toBe('m')
      dispose()
    })
  })

  it('a function is asked again when what it reads changes, also for the names', () => {
    api.createRoot((dispose) => {
      const [more, setMore] = api.createSignal<Record<string, unknown>>({ a: 1 })
      const props = api.mergeProps({ base: true }, more) as Record<string, unknown>
      expect([Object.keys(props), props.a, 'b' in props]).toEqual([['base', 'a'], 1, false])
      setMore({ b: 2 })
      expect([Object.keys(props), props.a, 'b' in props]).toEqual([['base', 'b'], undefined, true])
      dispose()
    })
  })
})

it('a component has its defaults, whatever the one around it passes', () => {
  const { mergeProps, render } = Layer
  const Button = (given: { size?: 's' | 'm' | undefined; label: string }) => {
    const props = mergeProps({ size: 'm' as const, tone: 'plain' }, given)
    const text: 's' | 'm' = props.size

    return jsx('button', { class: `${text} ${props.tone}`, children: props.label })
  }
  const page = document.createElement('div')
  const remove = render(() => jsx(Button, { size: undefined, label: 'go' }), page)
  expect(page.innerHTML.replace(/<!--.*?-->/g, '')).toBe('<button class="m plain">go</button>')
  remove()
})
