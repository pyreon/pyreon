/** @jsxImportSource @pyreon/solid-compat */
/** `children()`: the values are those of solid-js 1.9.21, which the first tests run too. */
import * as Solid from 'solid-js/dist/solid.js'
import * as Layer from '../index'
import type { ParentProps } from '../index'

const { children, createSignal, render } = Layer
type Api = Pick<typeof Solid, 'children' | 'createRoot' | 'createSignal'>

describe.each<[string, Api]>([
  ['solid-js', Solid],
  ['this layer', Layer as unknown as Api],
])('on %s', (_name, api) => {
  const renderRow = (item: string) => item
  it.each<[string, unknown, unknown, unknown[]]>([
    ['one child', 'x', 'x', ['x']],
    ['none', undefined, undefined, []],
    ['`null`', null, null, []],
    ['zero', 0, 0, [0]],
    ['a function', () => () => 'x', 'x', ['x']],
    ['lists in lists', ['a', () => ['b', () => 'c'], [1, [null]], false], ['a', 'b', 'c', 1, null, false], ['a', 'b', 'c', 1, null, false]],
    ['a function that takes something', renderRow, renderRow, [renderRow]],
  ])('%s', (_case, given, value, list) => {
    api.createRoot((dispose) => {
      const content = api.children(() => given as never)
      expect([content(), content.toArray()]).toEqual([value, list])
      dispose()
    })
  })

  it('follows a signal in a nested function', () => {
    api.createRoot((dispose) => {
      const [name, setName] = api.createSignal('ann')
      const content = api.children(() => ['hi', () => name()] as never)
      expect(content()).toEqual(['hi', 'ann'])
      setName('bob')
      expect(content()).toEqual(['hi', 'bob'])
      dispose()
    })
  })
})

it('a component shows what a function child reads, also when it changes', async () => {
  const [name, setName] = createSignal('ann')
  let renders = 0
  const List = (props: ParentProps) => {
    renders++
    const items = children(() => props.children)

    return (
      <ul>
        {items.toArray().map((item) => (
          <li>{item}</li>
        ))}
      </ul>
    )
  }
  const page = document.createElement('div')
  const html = () => page.innerHTML.replace(/<!--.*?-->/g, '')
  const remove = render(
    () => (
      <List>
        <b>one</b>
        {() => name()}
      </List>
    ),
    page,
  )
  expect([html(), renders]).toEqual(['<ul><li><b>one</b></li><li>ann</li></ul>', 1])
  setName('bob')
  await new Promise((resolve) => setTimeout(resolve, 2))
  expect([html(), renders]).toEqual(['<ul><li><b>one</b></li><li>bob</li></ul>', 2])
  remove()
})
