/** @jsxImportSource @pyreon/solid-compat */
/** Expected values: the same steps run on solid-js 1.9.21. */
import { createContext as coreContext, nativeCompat, provide } from '@pyreon/core'
import { settle } from '@pyreon/test-utils/render-counter'
import { type Component, type Context, createContext, createSignal, type JSXElement, render, useContext } from '../index'

let page: HTMLElement
let end = () => {}
const html = () => page.innerHTML.replace(/<!--.*?-->/g, '')

async function show(make: () => JSXElement): Promise<string> {
  page = document.createElement('div')
  end = render(make, page)
  await settle()

  return html()
}

afterEach(() => end())

const Size = createContext('medium')
const User = createContext<{ name: string }>()
const Shown: Component<{ of: Context<any> }> = (props) => <b>{String(useContext(props.of))}</b>

it('<Provider> is an element, with one child, several or none', async () => {
  const page = await show(() => (
    <main>
      <Size.Provider value="large">
        <Shown of={Size} />
        <Size.Provider value="small">
          <Shown of={Size} />
        </Size.Provider>
      </Size.Provider>
      <Shown of={Size} />
      <Size.Provider value="large">{null}</Size.Provider>
    </main>
  ))
  expect(page).toBe('<main><b>large</b><b>small</b><b>medium</b></main>')
})

it('its value and a missing default have their types', () => {
  expectTypeOf(User.defaultValue).toEqualTypeOf<{ name: string } | undefined>()
  expectTypeOf(useContext(User)).toEqualTypeOf<{ name: string } | undefined>()
  expectTypeOf(useContext(Size)).toEqualTypeOf<string>()
  // @ts-expect-error a context of strings takes no number
  void (() => <Size.Provider value={1}>x</Size.Provider>)
  // @ts-expect-error it needs a value
  void (() => <Size.Provider>x</Size.Provider>)
})

it('undefined is the default, null is a value', async () => {
  const page = await show(() => (
    <main>
      <Size.Provider value={undefined as never}>
        <Shown of={Size} />
      </Size.Provider>
      <Size.Provider value={null as never}>
        <Shown of={Size} />
      </Size.Provider>
      <User.Provider value={undefined}>
        <Shown of={User} />
      </User.Provider>
    </main>
  ))
  expect(page).toBe('<main><b>medium</b><b>null</b><b>undefined</b></main>')
})

const Live = createContext<() => string>(() => 'medium')

const LiveSize: Component = () => {
  const size = useContext(Live)

  return <i>{size()}</i>
}

it('its value is read once, so a value that changes is given as a function', async () => {
  let set!: (size: string) => void
  await show(() => {
    const App = () => {
      const [size, setSize] = createSignal('large')
      set = setSize

      return (
        <Live.Provider value={size}>
          <Size.Provider value={size()}>
            <Shown of={Size} />
            <LiveSize />
          </Size.Provider>
        </Live.Provider>
      )
    }

    return <App />
  })
  expect(html()).toBe('<b>large</b><i>large</i>')
  set('small')
  await settle()
  expect(html()).toBe('<b>large</b><i>small</i>')
})

it('a context of @pyreon/core works too', async () => {
  const Theme = coreContext('light')
  const Dark = nativeCompat((props: { children?: JSXElement }) => {
    provide(Theme, 'dark')

    return props.children ?? null
  })
  expect(
    await show(() => (
      <main>
        <Dark>
          <Shown of={Theme as Context<string>} />
        </Dark>
        <Shown of={Theme as Context<string>} />
      </main>
    )),
  ).toBe('<main><b>dark</b><b>light</b></main>')
})
