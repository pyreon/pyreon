/**
 * #5483: a component whose root is an async component works after hydration.
 *
 * The server writes one `<!--$pas-->…<!--$pae-->` pair, around the output of
 * the async component. A component above it that is not async met the opening
 * marker first and took the range for its own, as it must for `island()`, which
 * is async on the server only. The async component then did not find its range:
 * the server text stayed on the page and nothing in it worked.
 *
 * Every page goes through the real compiler for both sides. It is hydrated,
 * then the signal changes and the element is clicked.
 */
import {
  type ComponentFn,
  createContext,
  For,
  h,
  provide,
  Show,
  Suspense,
  useContext,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as ssrHelpers from '@pyreon/runtime-server'
import { loadStreamed } from '@pyreon/test-utils/load-streamed'
import { hydrateRoot, onHydrationMismatch } from '../index'
import { streamedPage } from './_streamed-page'
import { compilePlainModule } from './plain-harness'

const Theme = createContext('none')

const Provider = (props: { children?: VNodeChild }): VNodeChild => {
  provide(Theme, 'dark')

  return props.children
}

/** What `island()` is: async on the server, where it waits for its code, and its host element in a browser. */
const onServer = (Isle: ComponentFn) => (async () => Isle({})) as unknown as ComponentFn

const name = signal('Ann')
const open = signal(true)
const click = vi.fn()
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 1))

const LATER = `
const Later = async () => {
  await later()
  return <p id="a" onClick={click}>{() => name()}</p>
}
`

const ISLE = '<section id="a" onClick={click}>{() => name()}</section>'

/** A page that shows another component first. */
type Switching = ComponentFn & { First: ComponentFn }

/** The page's `App`, as the build for the server or for the browser makes it. */
function app(source: string, ssr: boolean): ComponentFn {
  const scope = {
    name,
    open,
    click,
    later,
    For,
    Provider,
    Show,
    Suspense,
    Theme,
    useContext,
    isle: ssr ? onServer : (Isle: ComponentFn) => Isle,
  }

  return compilePlainModule<{ App: ComponentFn }>(
    LATER + source,
    ['App'],
    { ...scope, ...ssrHelpers },
    { ssr, ssrTemplate: ssr },
  ).exports.App
}

describe('an async component at the root of another one, hydrated', () => {
  let page: HTMLElement
  const reported: string[] = []
  let stopReports: () => void

  beforeEach(() => {
    name.set('Ann')
    click.mockClear()
    reported.length = 0
    page = document.createElement('div')
    document.body.append(page)
    stopReports = onHydrationMismatch((m) =>
      reported.push(`${m.type}: ${String(m.expected)}, ${String(m.actual)}`),
    )
    vi.spyOn(console, 'warn').mockImplementation((text) => void reported.push(String(text)))
  })
  afterEach(() => {
    page.remove()
    stopReports()
    vi.restoreAllMocks()
  })

  const plain = () => page.innerHTML.replace(/<!--.*?-->| id="a"/g, '')

  it.each<[string, string, string]>([
    ['alone', 'const App = () => <div><Later /></div>', '<div><p>*</p></div>'],
    ['as the page', 'const App = Later', '<p>*</p>'],
    [
      'in an element',
      'const App = () => <section><Later /></section>',
      '<section><p>*</p></section>',
    ],
    [
      'as the root',
      'const Outer = () => <Later />\nconst App = () => <div><Outer /></div>',
      '<div><p>*</p></div>',
    ],
    ['as the root of the page', 'const App = () => <Later />', '<p>*</p>'],
    [
      'as the root, two levels',
      'const In = () => <Later />\nconst Out = () => <In />\nconst App = () => <div><Out /><b>b</b></div>',
      '<div><p>*</p><b>b</b></div>',
    ],
    ['first in a fragment', 'const App = () => <><Later /><i>x</i></>', '<p>*</p><i>x</i>'],
    [
      'first in a fragment, with neighbours',
      'const Two = () => <><Later /><i>x</i></>\nconst App = () => <div><b>b</b><Two /><u>u</u></div>',
      '<div><b>b</b><p>*</p><i>x</i><u>u</u></div>',
    ],
    ['after nothing in a fragment', 'const App = () => <>{null}{false}<Later /></>', '<p>*</p>'],
    [
      'in <Show>',
      'const Outer = () => <Later />\nconst App = () => <Show when={true}><Outer /></Show>',
      '<p>*</p>',
    ],
    [
      'in a ternary',
      'const Outer = () => <Later />\nconst App = () => <div>{open() ? <Outer /> : <i />}</div>',
      '<div><p>*</p></div>',
    ],
    [
      'in <Suspense>',
      'const Outer = () => <Later />\nconst App = () => <Suspense fallback="wait"><Outer /></Suspense>',
      '<p>*</p>',
    ],
    ['in a provider', 'const App = () => <Provider><Later /></Provider>', '<p>*</p>'],
    [
      'in another async component',
      'const Out = async () => { await later(); return <Later /> }\nconst App = () => <Out />',
      '<p>*</p>',
    ],
    [
      'as island()',
      `const Isle = isle(() => ${ISLE})\nconst App = () => <div><Isle /><b>b</b></div>`,
      '<div><section>*</section><b>b</b></div>',
    ],
    [
      'as island(), the root',
      `const Isle = isle(() => ${ISLE})\nconst App = () => <Isle />`,
      '<section>*</section>',
    ],
    [
      'as island(), first in a fragment',
      `const Isle = isle(() => ${ISLE})\nconst App = () => <><Isle /><b>b</b></>`,
      '<section>*</section><b>b</b>',
    ],
    [
      'as island(), with a component as its root',
      `const In = () => ${ISLE}\nconst Isle = isle(() => <In />)\nconst App = () => <Isle />`,
      '<section>*</section>',
    ],
    [
      'as island(), from a function',
      `const Isle = isle(() => () => ${ISLE})\nconst App = () => <Isle />`,
      '<section>*</section>',
    ],
    // Whatever the components in front of it render, also nothing.
    ...['null', 'false', "''", '[]', '<></>', '({}).children', '<><Nought /></>', "' '"].map(
      (nothing): [string, string, string] => [
        `after a component that renders ${nothing}`,
        `const Nought = () => null\nconst Track = () => ${nothing}\nconst App = () => <main><Suspense fallback="wait"><Track /><Track /><Later /></Suspense></main>`,
        `<main>${nothing === "' '" ? '  ' : ''}<p>*</p></main>`,
      ],
    ),
    [
      'after a component that renders nothing and a node',
      'const Track = () => null\nconst App = () => <main><Track /><i>i</i><Track /><Later /><Track /><u>u</u></main>',
      '<main><i>i</i><p>*</p><u>u</u></main>',
    ],
    [
      'on the server only, after one that renders nothing',
      `const Track = () => null\nconst Isle = isle(() => ${ISLE})\nconst App = () => <><Track /><Track /><Isle /><b>b</b></>`,
      '<section>*</section><b>b</b>',
    ],
    [
      'on the server only, behind a component between a text and the space after it',
      `const Track = () => null\nconst Head = () => <h1>h</h1>\nconst Isle = isle(() => <><Head />${ISLE}</>)\nconst App = () => <div>text<Track />{' '}<Isle /><b>b</b></div>`,
      '<div>text <h1>h</h1><section>*</section><b>b</b></div>',
    ],
    // Async on the server only, like a component that waits for data the browser has already.
    [
      'on the server only, with two elements',
      `const Head = () => <h1>h</h1>\nconst Main = () => ${ISLE}\nconst Isle = isle(() => <><Head /><Main /></>)\nconst App = () => <div><Isle /><b>b</b></div>`,
      '<div><h1>h</h1><section>*</section><b>b</b></div>',
    ],
    [
      'on the server only, with two elements, two levels',
      `const Head = () => <h1>h</h1>\nconst Main = () => ${ISLE}\nconst In = () => <><Head /><i>i</i></>\nconst Isle = isle(() => <><In /><Main /></>)\nconst Out = () => <><Isle /><u>u</u></>\nconst App = () => <div><Out /><b>b</b></div>`,
      '<div><h1>h</h1><i>i</i><section>*</section><u>u</u><b>b</b></div>',
    ],
    [
      'on the server only, with a text and an element',
      `const Isle = isle(() => <>{'text '}<Main /></>)\nconst Main = () => ${ISLE}\nconst Out = () => <Isle />\nconst App = () => <div><Out /><b>b</b></div>`,
      '<div>text <section>*</section><b>b</b></div>',
    ],
    [
      'on the server only, twice at one place',
      `const Head = () => <h1>h</h1>\nconst Isle = isle(() => ${ISLE})\nconst Two = isle(() => <><Isle /><Head /></>)\nconst App = () => <div><Two /><b>b</b></div>`,
      '<div><section>*</section><h1>h</h1><b>b</b></div>',
    ],
    [
      'on the server only, around one that is async in both',
      'const Isle = isle(() => <Later />)\nconst App = () => <div><Isle /><b>b</b></div>',
      '<div><p>*</p><b>b</b></div>',
    ],
  ])('%s', async (_name, source, html) => {
    page.innerHTML = await ssrHelpers.renderToString(h(app(source, true), null))
    const el = page.querySelector<HTMLElement>('#a')
    expect(plain()).toBe(html.replace('*', 'Ann'))

    const stop = hydrateRoot(page, h(app(source, false), null))
    await later()
    await later()
    name.set('Bob')
    expect(plain()).toBe(html.replace('*', 'Bob'))
    expect(page.querySelector('#a')).toBe(el)
    el?.click()
    expect(click).toHaveBeenCalledTimes(1)
    expect(reported).toEqual([])

    stop()
    expect(page.innerHTML).toBe('')
  })

  // `hydrate(() => <App />, el)` of a compat layer: the server had `<App />`.
  it.each([1, 2])('below %d functions the server did not have', async (levels) => {
    const source = 'const Outer = () => <Later />\nconst App = () => <Outer />'
    const Page = app(source, false)
    page.innerHTML = await ssrHelpers.renderToString(h(app(source, true), null))
    const el = page.querySelector('#a')
    let root: VNodeChild = h(Page, null)
    for (let i = 0; i < levels; i++) {
      const below = root
      root = (() => below) as VNodeChild
    }
    const stop = hydrateRoot(page, root)
    await later()
    await later()
    name.set('Bob')
    expect(plain()).toBe('<p>Bob</p>')
    expect(page.querySelector('#a')).toBe(el)
    expect(reported).toEqual([])

    stop()
    expect(page.innerHTML).toBe('')
  })

  // The page the server rendered had other components: the content may be built
  // again, but it is never on the page twice, and it works. One node takes the
  // range, so what is behind it keeps its nodes.
  it.each<{ name: string; inside: string; rebuilt?: boolean; lost?: string }>([
    { name: 'an element', inside: '<Main />' },
    { name: 'an element without a template', inside: '<div><Main /></div>' },
    { name: 'a text', inside: "{'text '}" },
    { name: 'a component behind one that renders nothing', inside: '{null}<Nought /><Main />' },
    { name: 'a function', inside: '{() => <Main />}' },
    { name: 'a function with a text', inside: "{() => 'text '}<Main />", rebuilt: true },
    { name: 'a list', inside: '<For each={[1]} by={(n) => n}>{() => <Main />}</For>' },
    { name: 'a text and an element', inside: "{'text '}<Main />", rebuilt: true },
    { name: 'two elements', inside: '<Main /><i>i</i>', rebuilt: true },
    // This one has no range then, so its content is not shown.
    {
      name: 'an element, not the async component behind it,',
      inside: '<Main /><Later />',
      lost: '<p>Ann</p>',
    },
  ])(
    'shows $name once when no component has the number',
    async ({ inside, rebuilt, lost = '' }) => {
      const source = `const Nought = () => null\nconst Main = () => ${ISLE}\nconst Isle = isle(() => <>${inside}</>)\nconst App = () => <div><Isle /><b>b</b></div>`
      const html = await ssrHelpers.renderToString(h(app(source, true), null))
      // What the server writes when it lost the count.
      page.innerHTML = html.replace('$pas', '$pasNaN')
      expect(page.innerHTML).toContain('$pasNaN')
      const shown = plain().replace(lost, '')
      const behind = page.querySelector('div > b')
      const stop = hydrateRoot(page, h(app(source, false), null))
      await later()
      await later()
      expect(plain()).toBe(shown)
      if (!rebuilt) expect(page.querySelector('div > b')).toBe(behind)
      name.set('Bob')
      expect(plain()).toBe(shown.replaceAll('Ann', 'Bob'))
      const main = page.querySelector<HTMLElement>('section')
      main?.click()
      expect(click).toHaveBeenCalledTimes(main ? 1 : 0)
      stop()
      expect(page.innerHTML).toBe('')
    },
  )

  it('takes a range that no component has the number of', async () => {
    const source = 'const Outer = () => <Later />\nconst App = () => <div><Outer /><b>b</b></div>'
    const html = await ssrHelpers.renderToString(h(app(source, true), null))
    page.innerHTML = html.replace('$pas1', '$pasNaN')
    expect(page.innerHTML).toContain('$pasNaN')
    const el = page.querySelector<HTMLElement>('#a')
    hydrateRoot(page, h(app(source, false), null))
    await later()
    await later()
    name.set('Bob')
    el?.click()
    expect(plain()).toBe('<div><p>Bob</p><b>b</b></div>')
    expect(page.querySelector('#a')).toBe(el)
    expect(click).toHaveBeenCalledTimes(1)
  })

  // The HTML is what 0.59.1 wrote for these pages: no number says whose range it is.
  const SWAP =
    '<script>function __NS(s,t){var e=document.getElementById(s),l=document.getElementById(t);if(e&&l){e.replaceWith(l.content.cloneNode(!0));l.remove()}}document.currentScript&&document.currentScript.remove()</script>'
  it.each<{ name: string; jsx: string; html: string; atOnce?: string; shown: string }>([
    {
      name: 'first in a fragment',
      jsx: '<><Later /><i>behind</i></>',
      html: '<!--$pas--><p id="a">Ann</p><!--$pae--><i>behind</i>',
      shown: '<p>Ann</p><i>behind</i>',
    },
    {
      name: 'first in a layout',
      jsx: '<Pass><Later /><i>behind</i></Pass>',
      html: '<!--$pas--><p id="a">Ann</p><!--$pae--><i>behind</i>',
      shown: '<p>Ann</p><i>behind</i>',
    },
    {
      name: 'first in a layout in an element',
      jsx: '<main><Pass><Later /><i>behind</i></Pass></main>',
      html: '<main><!--$pas--><p id="a">Ann</p><!--$pae--><i>behind</i></main>',
      shown: '<main><p>Ann</p><i>behind</i></main>',
    },
    // The component with the two parts takes only the first range. The last part gets
    // the one that is left over, so it is built again and shows once it has loaded.
    {
      name: 'behind a component with two async parts',
      jsx: '<main><Two />text<Later /></main>',
      html: '<main><!--$pas--><p id="a">Ann</p><!--$pae--><!--$pas--><!--$pae-->text<!--$pas--><p id="a">Ann</p><!--$pae--></main>',
      atOnce: '<main><p>Ann</p>text</main>',
      shown: '<main><p>Ann</p>text<p>Ann</p></main>',
    },
    {
      name: 'first in a layout in a late part of a stream',
      jsx: '<main><Suspense fallback={<em>w</em>}><Pass><Later /><i>behind</i></Pass></Suspense></main>',
      html: `<main>${SWAP}<div id="pyreon-s-0"><em>w</em></div></main><template id="pyreon-t-0"><!--$--><!--$pas--><p id="a">Ann</p><!--$pae--><i>behind</i><!--/$--></template><script>__NS("pyreon-s-0","pyreon-t-0")</script>`,
      shown: '<main><p>Ann</p><i>behind</i></main>',
    },
    // The stream was cut off: the late part never came, so its fallback stays.
    {
      name: 'in a stream without its late part',
      jsx: '<main><Later /><Suspense fallback={<em>w</em>}><Later /></Suspense></main>',
      html: `<main><!--$pas--><p id="a">Ann</p><!--$pae-->${SWAP}<div id="pyreon-s-0"><em>w</em></div></main>`,
      shown: '<main><p>Ann</p><div id="pyreon-s-0"><em>w</em></div></main>',
    },
  ])('keeps its content on a page that 0.59.1 rendered, $name', async ({ jsx, html, shown, atOnce = shown }) => {
    const sent = loadStreamed(html)
    page.replaceChildren(...sent.childNodes)
    sent.remove()
    const source = `const Pass = (props) => props.children
const Empty = async () => { await later(); return null }
const Two = () => <><Later /><Empty /></>
const App = () => ${jsx}`
    hydrateRoot(page, h(app(source, false), null))
    expect(plain()).toBe(atOnce)
    await later()
    await later()
    expect(plain()).toBe(shown)
  })

  it('works when the end of its range never came, as in a stream that was cut off', async () => {
    const source = `const Isle = isle(() => ${ISLE})\nconst App = () => <div><Isle /></div>`
    const html = await ssrHelpers.renderToString(h(app(source, true), null))
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    page.innerHTML = html.replace('<!--$pae-->', '')
    hydrateRoot(page, h(app(source, false), null))
    expect(errors).not.toHaveBeenCalled()
    name.set('Bob')
    page.querySelector<HTMLElement>('#a')?.click()
    expect(plain()).toBe('<div><section>Bob</section></div>')
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('drops what the browser does not render, and goes on behind the range', async () => {
    const page2 = (inside: string) =>
      `const Head = () => <h1>h</h1>\nconst Isle = isle(() => <><Head />${inside}</>)\nconst App = () => <div><Isle /><b id="a" onClick={click}>{() => name()}</b></div>`
    page.innerHTML = await ssrHelpers.renderToString(
      h(app(page2('<i>old</i><i>old</i>'), true), null),
    )
    const el = page.querySelector<HTMLElement>('#a')
    hydrateRoot(page, h(app(page2(''), false), null))
    name.set('Bob')
    expect(plain()).toBe('<div><h1>h</h1><b>Bob</b></div>')
    expect(page.querySelector('#a')).toBe(el)
  })

  it('leaves the content of a component that throws, and goes on behind the range', async () => {
    const source = (body: string) =>
      `const Head = () => { ${body} }\nconst In = () => <Head />\nconst Isle = isle(() => <In />)\nconst App = () => <div><Isle /><b id="a" onClick={click}>{() => name()}</b></div>`
    vi.spyOn(console, 'error').mockImplementation(() => {})
    page.innerHTML = await ssrHelpers.renderToString(
      h(app(source('return <h1>h</h1>'), true), null),
    )
    const el = page.querySelector<HTMLElement>('#a')
    hydrateRoot(page, h(app(source('throw new Error("no")'), false), null))
    name.set('Bob')
    expect(plain()).toBe('<div><h1>h</h1><b>Bob</b></div>')
    expect(page.querySelector('#a')).toBe(el)
  })

  it('sees the context of the component that passes it on', async () => {
    const source = `
      const Themed = async () => { const theme = useContext(Theme); await later(); return <p id="a">{theme}</p> }
      const App = () => <Provider><Themed /></Provider>`
    page.innerHTML = await ssrHelpers.renderToString(h(app(source, true), null))
    const el = page.querySelector('#a')
    hydrateRoot(page, h(app(source, false), null))
    await later()
    await later()
    expect(plain()).toBe('<p>dark</p>')
    expect(page.querySelector('#a')).toBe(el)
    expect(reported).toEqual([])
  })
})

/**
 * `hydrateRoot(el, () => <App />)`: the server rendered `<App />`, so the first
 * range in the container belongs to something inside. The function took it.
 */
describe.each([
  ['renderToString', (root: VNode) => ssrHelpers.renderToString(root)],
  ['renderToStream', streamedPage],
])('a function as the root, hydrated from %s', (_name, renderPage) => {
  let page: HTMLElement
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    name.set('Ann')
    open.set(true)
    click.mockClear()
    page = document.createElement('div')
    document.body.append(page)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    page.remove()
    vi.restoreAllMocks()
  })

  const plain = () => page.innerHTML.replace(/<!--.*?-->| id="a"/g, '')
  const MAIN = `const Main = () => ${ISLE}\n`

  it.each([
    ['a component', `${MAIN}const App = () => <Main />`, '<section>*</section>'],
    ['an async component', 'const App = () => <Later />', '<p>*</p>'],
    [
      'an async component below <Suspense>',
      'const App = () => <Suspense fallback="wait"><Later /></Suspense>',
      '<p>*</p>',
    ],
    [
      'a component that returns a function',
      `${MAIN}const App = () => () => <Main />`,
      '<section>*</section>',
    ],
    ['a text', 'const App = () => () => name()', '*'],
    [
      'an async component and neighbours',
      `${MAIN}const App = () => <><Main /><Suspense fallback="wait"><Later /></Suspense><u>u</u></>`,
      '<section>*</section><p>*</p><u>u</u>',
    ],
  ])('works around %s', async (_what, source, html) => {
    const root = (ssr: boolean) => {
      const App = app(source, ssr)

      return (() => h(App, null)) as unknown as VNode
    }
    const shown = (who: string) => html.replaceAll('*', who)
    // The server may get the function too: the HTML is the same.
    const both = await renderPage(root(true))
    page.innerHTML = await renderPage(h(app(source, true), null))
    expect(both).toBe(page.innerHTML)
    const nodes = [...page.querySelectorAll<HTMLElement>('*')]
    expect(plain()).toBe(shown('Ann'))
    const stop = hydrateRoot(page, root(false))
    await later()
    await later()
    name.set('Bob')
    expect(plain()).toBe(shown('Bob'))
    expect([...page.querySelectorAll('*')].every((el, i) => el === nodes[i])).toBe(true)
    for (const node of nodes) node.click()
    expect(click).toHaveBeenCalledTimes(html.split('>*').length - 1)
    expect(warn).not.toHaveBeenCalled()

    stop()
    expect(page.innerHTML).toBe('')
  })

  it.each([
    ['nothing first', '() => null', ''],
    ['a page first', '() => <Suspense fallback="wait"><Later /></Suspense>', '<p>Ann</p>'],
  ])('may render something else later, %s', async (_what, first, html) => {
    const source = `${MAIN}const First = ${first}\nconst App = () => <Main />`
    const scope = (ssr: boolean) => app(`${source}\nApp.First = First`, ssr) as Switching
    page.innerHTML = await renderPage(h(scope(true).First, null))
    expect(plain()).toBe(html)
    const App = scope(false)
    const stop = hydrateRoot(page, () => h(open() ? App.First : App, null))
    await later()
    await later()
    page.querySelector<HTMLElement>('#a')?.click()
    expect(click).toHaveBeenCalledTimes(html ? 1 : 0)
    open.set(false)
    expect(plain()).toBe('<section>Ann</section>')
    page.querySelector<HTMLElement>('#a')?.click()
    expect(click).toHaveBeenCalledTimes(html ? 2 : 1)
    expect(warn).not.toHaveBeenCalled()
    stop()
    expect(plain()).toBe('')
  })

  it('leaves the page of the server when a component throws', async () => {
    const source = (body: string) => `const App = () => { ${body} }`
    vi.spyOn(console, 'error').mockImplementation(() => {})
    page.innerHTML = await renderPage(h(app(source('return <h1>h</h1>'), true), null))
    const App = app(source('throw new Error("no")'), false)
    hydrateRoot(page, () => h(App, null))
    expect(plain()).toBe('<h1>h</h1>')
  })
})
