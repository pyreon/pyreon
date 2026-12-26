/**
 * A streamed `<Suspense>` whose content never came, hydrated: it timed out or
 * failed on the server, or it is still on its way. The page then has the
 * fallback, in a range that opens with an empty `<template id="pyreon-s-…">`.
 *
 * There is nothing to adopt, so the boundary mounts as on a new page. Adopting
 * the fallback as if it were the content left the page empty for good when the
 * content was an async component, and reported a mismatch when it was not.
 *
 * What a parser makes of such a range in a table is in
 * `hydrate-suspense-unsent.browser.test.tsx`.
 */
import { type ComponentFn, For, h, lazy, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '../index'
import { compilePlainModule } from './plain-harness'

const name = signal('Ann')
const click = vi.fn()
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 1))
const numbers = [1, 2]

const CONTENT = `
const Content = () => <p onClick={click}>{() => name()}</p>
const Later = async () => {
  await later()
  return <Content />
}
const Lazy = lazy(async () => {
  await later()
  return { default: Content }
})
`

const app = (source: string) =>
  compilePlainModule<{ App: ComponentFn }>(
    CONTENT + source,
    ['App'],
    { name, click, later, lazy, numbers, For, Suspense },
    { ssr: false, ssrTemplate: false },
  ).exports.App

let slots = 0

/** What the server leaves where the content did not come in time. */
const unsent = (fallback: string) =>
  `<!--$--><template id="pyreon-s-${slots++}"></template>${fallback}<!--/$-->`

describe('a streamed <Suspense> whose content did not come, hydrated', () => {
  let page: HTMLElement
  const reported: string[] = []
  let stopReports: () => void

  beforeEach(() => {
    name.set('Ann')
    click.mockClear()
    reported.length = 0
    page = document.createElement('div')
    document.body.append(page)
    stopReports = onHydrationMismatch((m) => reported.push(`${m.type}: ${String(m.expected)}`))
    vi.spyOn(console, 'warn').mockImplementation((text) => void reported.push(String(text)))
  })
  afterEach(() => {
    page.remove()
    stopReports()
    vi.restoreAllMocks()
  })

  const plain = () => page.innerHTML.replace(/<!--.*?-->/g, '')

  /** The content is there, follows its signal and hears its click. */
  async function expectWorking(html: string, contents: number): Promise<void> {
    for (let i = 0; i < 4; i++) await later()
    expect(plain()).toBe(html.replaceAll('*', 'Ann'))
    name.set('Bob')
    expect(plain()).toBe(html.replaceAll('*', 'Bob'))
    for (const node of page.querySelectorAll('p')) node.click()
    expect(click).toHaveBeenCalledTimes(contents)
    expect(reported).toEqual([])
  }

  describe.each([
    ['a text', '"wait"', 'wait'],
    ['an element', '<i>wait</i>', '<i>wait</i>'],
    ['two elements', '<><i>wait</i><b>more</b></>', '<i>wait</i><b>more</b>'],
    ['nothing', '{null}', ''],
  ])('with %s as the fallback', (_what, fallback, html) => {
    const prop = fallback.startsWith('<') ? `{${fallback}}` : fallback

    it.each(['Later', 'Lazy'])('shows it until <%s> is there', async (content) => {
      const App = app(
        `const App = () => <div><Suspense fallback=${prop}><${content} /></Suspense><u>u</u></div>`,
      )
      page.innerHTML = `<div>${unsent(html)}<u>u</u></div>`
      const kept = page.querySelector('u')
      const stop = hydrateRoot(page, h(App, null))
      expect(plain()).toBe(`<div>${html}<u>u</u></div>`)
      await expectWorking('<div><p>*</p><u>u</u></div>', 1)
      expect(page.querySelector('u')).toBe(kept)
      stop()
      expect(plain()).toBe('')
    })

    it('shows content at once that a browser does not wait for', async () => {
      const App = app(
        `const App = () => <div><Suspense fallback=${prop}><Content /></Suspense><u>u</u></div>`,
      )
      page.innerHTML = `<div>${unsent(html)}<u>u</u></div>`
      const stop = hydrateRoot(page, h(App, null))
      expect(plain()).toBe('<div><p>Ann</p><u>u</u></div>')
      await expectWorking('<div><p>*</p><u>u</u></div>', 1)
      stop()
      expect(plain()).toBe('')
    })
  })

  const BOUNDARY = 'const Part = () => <Suspense fallback={<i>wait</i>}><Later /></Suspense>\n'
  const wait = () => unsent('<i>wait</i>')

  it.each<[string, string, () => string, string]>([
    ['as the page', 'const App = Part', wait, '<p>*</p>'],
    [
      'alone in an element',
      'const App = () => <div><Part /></div>',
      () => `<div>${wait()}</div>`,
      '<div><p>*</p></div>',
    ],
    [
      'twice, between texts',
      'const App = () => <div>a<Part />b<Part />c</div>',
      () => `<div>a${wait()}b${wait()}c</div>`,
      '<div>a<p>*</p>b<p>*</p>c</div>',
    ],
    [
      'in a function',
      'const App = () => <div>{() => <Part />}<u>u</u></div>',
      () => `<div><!--$-->${wait()}<!--/$--><u>u</u></div>`,
      '<div><p>*</p><u>u</u></div>',
    ],
    [
      'in rows',
      'const App = () => <div><For each={() => numbers} by={(n) => n}>{() => <b><Part /></b>}</For></div>',
      () =>
        `<div><!--pyreon-for--><!--k:1--><b>${wait()}</b><!--k:2--><b>${wait()}</b><!--/pyreon-for--></div>`,
      '<div><b><p>*</p></b><b><p>*</p></b></div>',
    ],
    [
      'in the content of another one',
      'const App = () => <div><Suspense fallback="out"><b><Part /></b></Suspense><u>u</u></div>',
      () => `<div><!--$--><b>${wait()}</b><!--/$--><u>u</u></div>`,
      '<div><b><p>*</p></b><u>u</u></div>',
    ],
    [
      'with another one in its fallback',
      'const App = () => <div><Suspense fallback={<Part />}><Later /></Suspense><u>u</u></div>',
      () => `<div>${unsent(wait())}<u>u</u></div>`,
      '<div><p>*</p><u>u</u></div>',
    ],
    [
      'in an async component',
      'const Out = async () => { await later(); return <b><Part /></b> }\nconst App = () => <div><Out /><u>u</u></div>',
      () => `<div><!--$pas--><b>${wait()}</b><!--$pae--><u>u</u></div>`,
      '<div><b><p>*</p></b><u>u</u></div>',
    ],
  ])('works %s', async (_where, source, server, html) => {
    const App = app(BOUNDARY + source)
    page.innerHTML = server()
    const stop = hydrateRoot(page, h(App, null))
    await expectWorking(html, html.split('*').length - 1)
    expect(page.querySelector('template')).toBeNull()
    stop()
    expect(plain()).toBe('')
  })

  it('works in a page that is a function', async () => {
    const App = app(`${BOUNDARY}const App = Part`)
    page.innerHTML = wait()
    const stop = hydrateRoot(page, () => h(App, null))
    await expectWorking('<p>*</p>', 1)
    stop()
    expect(plain()).toBe('')
  })

  // The script that brings the content looks for the template by its id.
  it('leaves nothing for content that comes after hydration to replace', () => {
    const App = app(`${BOUNDARY}const App = Part`)
    page.innerHTML = wait()
    const stop = hydrateRoot(page, h(App, null))
    expect(plain()).toBe('<i>wait</i>')
    stop()
  })

  it.each([
    ['a <template>', '<template id="mine"></template>'],
    // Earlier versions of the server write such an element around a fallback.
    ['an element with an id like the marker of ours', '<div id="pyreon-s-0"></div>'],
  ])('adopts content that came: %s', (_what, content) => {
    const App = app(
      `const App = () => <div><Suspense fallback="wait">${content}</Suspense><u>u</u></div>`,
    )
    page.innerHTML = `<div><!--$-->${content}<!--/$--><u>u</u></div>`
    const own = page.querySelector('[id]')
    const stop = hydrateRoot(page, h(App, null))
    expect(page.querySelector('[id]')).toBe(own)
    expect(reported).toEqual([])
    stop()
  })
})
