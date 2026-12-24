/** @jsxImportSource @pyreon/solid-compat */
/** `<Dynamic>`, `createDynamic` and `createComponent`: the same steps on solid-js 1.9.21 show the same page. */
import { serverRenderers } from '@pyreon/test-utils/server'
import {
  type Component,
  createComponent,
  createDynamic,
  createSignal,
  Dynamic,
  hydrate,
  onCleanup,
  type ParentProps,
  render,
  type ValidComponent,
} from '../index'
import { jsx } from '../jsx-runtime'

let page: HTMLElement
let end = () => {}
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))
const html = (text = page.innerHTML) => text.replace(/<!--.*?-->/g, '')

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
})

afterEach(() => {
  end()
  page.remove()
  end = () => {}
})

const counts = { made: 0, ended: 0 }
beforeEach(() => void Object.assign(counts, { made: 0, ended: 0 }))

const Counter = (props: ParentProps<{ step: number }>) => {
  const [count, setCount] = createSignal(0)
  onCleanup(() => counts.ended++)

  return (
    <button onClick={() => setCount(count() + props.step)}>
      {String(count())} {props.children}
    </button>
  )
}

const click = async () => {
  page.querySelector('button')?.click()
  await later()
}

describe.each<[string, (component: ValidComponent | undefined) => unknown]>([
  ['<Dynamic>', (component) => <Dynamic component={component as typeof Counter} step={2} children="times" />],
  ['createDynamic()', (component) => createDynamic(() => component as typeof Counter, { step: 2, children: 'times' })],
])('%s', (_name, dynamic) => {
  it('shows a component that has state, also when the component around it renders again', async () => {
    let again!: (title: string) => void
    const Page = () => {
      const [title, setTitle] = createSignal('one')
      again = setTitle

      return (
        <p title={title()}>{dynamic(Counter) as string}</p>
      )
    }
    end = render(() => <Page />, page)
    expect(html()).toBe('<p title="one"><button>0 times</button></p>')
    await click()
    await click()
    expect(html()).toBe('<p title="one"><button>4 times</button></p>')
    again('two')
    await later()
    expect(html()).toBe('<p title="two"><button>4 times</button></p>')
    expect(counts.ended).toBe(0)
  })

  it('shows another one instead, an element, or nothing', async () => {
    let choose!: (component: () => ValidComponent | undefined) => void
    const Page = () => {
      const [chosen, setChosen] = createSignal<ValidComponent | undefined>(Counter)
      choose = setChosen

      return <p>{dynamic(chosen()) as string}</p>
    }
    end = render(() => <Page />, page)
    await click()
    const Loud: Component<ParentProps<{ step: number }>> = (props) => <b>{props.children}!</b>
    choose(() => Loud)
    await later()
    expect([html(), counts.ended]).toEqual(['<p><b>times!</b></p>', 1])
    choose(() => 'i')
    await later()
    expect(html()).toBe('<p><i step="2">times</i></p>')
    choose(() => undefined)
    await later()
    expect(html()).toBe('<p></p>')
    choose(() => Counter)
    await later()
    expect(html()).toBe('<p><button>0 times</button></p>')
  })

  it.each(serverRenderers(jsx))('comes with its content from a server (%s)', async (_kind, renderPage) => {
    const App = () => <p>{dynamic(Counter) as string}</p>
    const answer = await renderPage(App)
    expect(html(answer)).toBe('<p><button>0 times</button></p>')
    page.innerHTML = answer
    const button = page.querySelector('button')
    end = hydrate(() => <App />, page)
    expect(page.querySelector('button')).toBe(button)
    await click()
    expect(html()).toBe('<p><button>2 times</button></p>')
  })
})

it('createDynamic() follows a signal that is made outside', async () => {
  const [tag, setTag] = createSignal('b')
  const Page = () => <p>{createDynamic(tag, { children: 'text' })}</p>
  end = render(() => <Page />, page)
  expect(html()).toBe('<p><b>text</b></p>')
  setTag('i')
  await later()
  expect(html()).toBe('<p><i>text</i></p>')
})

it('createComponent() makes a component with state', async () => {
  end = render(() => createComponent(Counter, { step: 5, children: 'made' }), page)
  await click()
  expect(html()).toBe('<button>5 made</button>')
})

it('the props are those of the component', () => {
  expect(<Dynamic component={Counter} step={1} />).toBeTruthy()
  // @ts-expect-error — `step` is a number
  expect(<Dynamic component={Counter} step="1" />).toBeTruthy()
  // @ts-expect-error — an anchor has no `step`
  expect(<Dynamic component="a" step={1} />).toBeTruthy()
})
