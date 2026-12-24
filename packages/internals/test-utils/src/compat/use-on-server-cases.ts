/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** `use(promise)` on a page of the server, while the promise is still open in the browser. */
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, Suspense } from '@pyreon/core'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompatLayer } from './layer'
import { areSame, question, type Setter, stage } from './stage'

interface Answers {
  ann: Promise<string>
  bob: Promise<string>
}

/** Another one for each request, as an app has it. */
const onServer = (): Answers => ({ ann: Promise.resolve('Ann'), bob: Promise.resolve('Bob') })

const LATE = '<template id="pyreon-t-'

/** Runs the scripts of a stream: what came late goes to its place. */
function runSwaps(stream: string): void {
  const helper = /<script[^>]*>(function __NS[^]*?)__NS\(\)<\/script>/.exec(stream)?.[1]
  for (const [, place, content] of stream.matchAll(/__NS\("([^"]+)","([^"]+)"\)/g)) {
    // oxlint-disable-next-line no-new-func -- the page's own script
    new Function('document', `${helper}__NS("${place}","${content}")`)(document)
  }
}

/** A page as a browser without scripts has it. */
function withoutScripts(html: string): string {
  const page = document.createElement('div')
  page.innerHTML = html
  page.querySelectorAll('script').forEach((el) => el.remove())

  return page.innerHTML
}

export function serverUseCases(layer: CompatLayer): void {
  const { act, createContext, Fragment, h, hydrate, memo, use, useLayoutEffect, useState } = layer
  const { page, html } = stage(layer)
  const waiting = (...children: VNodeChild[]): VNode => h(Suspense as ComponentFn, { fallback: h('i', null, 'wait') }, ...children)
  const elements = () => [...page.el.querySelectorAll('*')]
  const Name = ({ of, as = 'p' }: { of: Promise<string>; as?: string }) => h(as, null, use(of))
  const Text = ({ of }: { of: Promise<string> }) => use(of)
  const Both = ({ ann, bob }: Answers) => h('p', null, `${use(ann)} ${use(bob)}`)
  const Above = ({ ann, bob }: Answers) => h(Fragment, null, h('h1', null, use(ann)), h(Name, { of: bob }))
  const Parts = ({ ann, bob }: Answers) => h(Fragment, null, h('h1', null, use(ann)), waiting(h(Name, { of: bob })))
  const Kept = memo(Name)
  const Nothing = ({ of }: { of: Promise<string> }) => (use(of) ? null : 'x')

  /** What is written to the console while the browser takes the page over. */
  const said: unknown[] = []
  beforeEach(() => {
    said.length = 0
    for (const how of ['error', 'warn'] as const) vi.spyOn(console, how).mockImplementation((...args) => void said.push(args[0]))
  })
  afterEach(() => void vi.restoreAllMocks())

  /** The page of the server, taken over by a browser that has no answer yet. */
  async function open(view: (of: Answers) => VNode, sent?: string) {
    page.el.innerHTML = sent ?? (await renderToString(view(onServer())))
    const ann = question()
    const bob = question()
    await act(() => void hydrate(page.el, view({ ann: ann.promise, bob: bob.promise })))

    return { ann, bob }
  }

  describe('use(promise), answered on the server and open in the browser', () => {
    const views: [what: string, view: (of: Answers) => VNode, expected: string][] = [
      ['an element', ({ ann }) => waiting(h('main', null, h(Name, { of: ann }))), '<main><p>Ann</p></main>'],
      ['a text between others', ({ ann }) => waiting(h('main', null, 'a', h(Text, { of: ann }), 'b')), '<main>aAnnb</main>'],
      [
        'two beside each other',
        ({ ann, bob }) => waiting(h('main', null, h(Name, { of: ann }), h(Name, { of: bob, as: 'b' }), h('u', null, 'end'))),
        '<main><p>Ann</p><b>Bob</b><u>end</u></main>',
      ],
      ['two in one body', (of) => waiting(h('main', null, h(Both, of))), '<main><p>Ann Bob</p></main>'],
      ['one below the other', (of) => waiting(h('main', null, h(Above, of))), '<main><h1>Ann</h1><p>Bob</p></main>'],
      ['one with a boundary of its own', (of) => h('main', null, h(Parts, of)), '<main><h1>Ann</h1><p>Bob</p></main>'],
      ['nothing but the boundary', ({ ann }) => waiting(h(Name, { of: ann })), '<p>Ann</p>'],
      ['no boundary', ({ ann }) => h('main', null, h(Name, { of: ann }), h('u', null, 'end')), '<main><p>Ann</p><u>end</u></main>'],
      ['nothing around it', ({ ann }) => h(Name, { of: ann }), '<p>Ann</p>'],
      ['memo', ({ ann }) => waiting(h('main', null, h(Kept, { of: ann }))), '<main><p>Ann</p></main>'],
      ['a component that shows nothing', ({ ann }) => waiting(h('main', null, h(Nothing, { of: ann }), 'end')), '<main>end</main>'],
    ]

    it.each(views)('%s: the nodes of the server stay, and are taken over', async (_what, view, expected) => {
      const { ann, bob } = await open(view)
      const sent = elements()
      expect(html()).toBe(expected)
      await act(() => ann.answer('Ann'))
      expect(html()).toBe(expected)
      await act(() => bob.answer('Bob'))
      expect(html()).toBe(expected)
      expect(areSame(elements(), sent)).toBe(true)
      expect(page.el.innerHTML).not.toContain('$-->')
      expect(said).toEqual([])
    })

    it.each(views)('%s: the page is the same when the answer was there before', async (_what, view) => {
      const of = onServer()
      const first = await renderToString(view(of))
      expect(await renderToString(view(of))).toBe(first)
    })

    it.each<[string, (of: Answers) => VNode, string]>([
      ['at the top', ({ ann }) => h('main', null, h(Name, { of: ann }), h('u', null, 'end')), '<main><p>Ann</p><u>end</u></main>'],
      [
        'in a <Suspense> whose content comes later',
        ({ ann }) => h('main', null, h('h1', null, 'x'), waiting(h(Name, { of: ann }), h('b', null, 'y')), h('u', null, 'end')),
        '<main><h1>x</h1><p>Ann</p><b>y</b><u>end</u></main>',
      ],
    ])('a stream, %s', async (what, view, expected) => {
      const later = what !== 'at the top'
      const stream = await new Response(renderToStream(view(onServer()))).text()
      expect(stream.includes(LATE)).toBe(later)
      page.el.innerHTML = stream
      runSwaps(stream)
      page.el.querySelectorAll('script').forEach((el) => el.remove())
      const { ann } = await open(view, page.el.innerHTML)
      const sent = elements()
      expect(html()).toBe(expected)
      await act(() => ann.answer('Ann'))
      expect(html()).toBe(expected)
      expect(areSame(elements(), sent)).toBe(true)

      // Taken over before the rest of the page is there.
      const first = later ? stream.slice(0, stream.indexOf(LATE)) : stream
      const next = await open(view, withoutScripts(first))
      const rest = document.createElement('div')
      rest.innerHTML = stream.slice(first.length)
      page.el.append(...rest.querySelectorAll('template'))
      runSwaps(stream)
      await act(() => next.ann.answer('Ann'))
      expect(html()).toBe(expected)
      expect(said).toEqual([])
    })

    it('has its state and its handlers from then on, and what was typed stays', async () => {
      const Form = ({ of }: { of: Promise<string> }) => {
        const [n, setN] = useState(0)

        return h('form', null, h('input', { name: use(of) }), h('b', { onClick: () => setN(n + 1) }, n))
      }
      const { ann } = await open((of) => waiting(h(Form, { of: of.ann })))
      const input = page.el.querySelector('input')!
      input.value = 'typed'
      await act(() => ann.answer('Ann'))
      await act(() => page.el.querySelector('b')!.click())
      expect(html()).toBe('<form><input name="Ann"><b>1</b></form>')
      expect(page.el.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
    })

    it('shows the answer of the browser when it is another one', async () => {
      const Page = ({ of }: { of: Promise<string> }) => {
        const name = use(of)
        useLayoutEffect(() => void page.log.push(page.el.textContent!))

        return name === 'Ann' ? [h('p', { key: 1 }, name), h('u', { key: 2 }, 'x')] : h('p', null, name)
      }
      const { ann } = await open((of) => waiting(h('main', null, h(Page, { of: of.ann }), h('b', null, 'end'))))
      expect(html()).toBe('<main><p>Ann</p><u>x</u><b>end</b></main>')
      await act(() => ann.answer('Eve'))
      expect(html()).toBe('<main><p>Eve</p><b>end</b></main>')
      expect(page.log).toEqual(['Eveend'])
    })

    it('an error goes to the error boundary, and the nodes of the server go', async () => {
      const { ann } = await open((of) =>
        h(ErrorBoundary, { fallback: (error) => h('i', null, (error as Error).message), children: waiting(h(Name, { of: of.ann })) }),
      )
      expect(html()).toBe('<p>Ann</p>')
      await act(() => ann.fail(new Error('no name')))
      expect(html()).toBe('<i>no name</i>')
    })

    it('goes while it waits, and an answer after that changes nothing', async () => {
      let show!: Setter<boolean>
      const App = ({ ann }: Answers) => {
        const [shown, setShown] = useState(true)
        show = setShown

        return waiting(h('main', null, shown ? h(Name, { of: ann }) : h('b', null, 'gone')))
      }
      const { ann } = await open((of) => h(App, of))
      await act(() => show(false))
      expect(html()).toBe('<main><b>gone</b></main>')
      await act(() => ann.answer('Ann'))
      expect(html()).toBe('<main><b>gone</b></main>')
    })

    it('moves while it waits', async () => {
      let turn!: Setter<boolean>
      const App = ({ ann, bob }: Answers) => {
        const [turned, setTurned] = useState(false)
        turn = setTurned
        const list = [h(Name, { key: 'a', of: ann }), h('hr', { key: 'line' }), h(Name, { key: 'b', of: bob })]

        return waiting(h('main', null, turned ? list.reverse() : list))
      }
      const { ann, bob } = await open((of) => h(App, of))
      await act(() => turn(true))
      expect(html()).toBe('<main><p>Bob</p><hr><p>Ann</p></main>')
      const sent = elements()
      await act(() => bob.answer('Bob'))
      await act(() => ann.answer('Ann'))
      expect(html()).toBe('<main><p>Bob</p><hr><p>Ann</p></main>')
      expect(areSame(elements(), sent)).toBe(true)
    })

    it('one that comes later shows the fallback, and then both are there once', async () => {
      let add!: Setter<boolean>
      const App = ({ ann, bob }: Answers) => {
        const [more, setMore] = useState(false)
        add = setMore

        return waiting(h('main', null, h(Name, { of: ann }), more && h(Name, { of: bob })))
      }
      const { ann, bob } = await open((of) => h(App, of))
      await act(() => add(true))
      expect(html()).toBe('<i>wait</i>')
      await act(() => ann.answer('Ann'))
      await act(() => bob.answer('Bob'))
      expect(html()).toBe('<main><p>Ann</p><p>Bob</p></main>')
    })
  })

  describe('use(promise) on one side only', () => {
    it('in the browser the answer is there already', async () => {
      let server = true
      const Page = ({ of }: { of: Promise<string> }) => h('p', null, server ? use(of) : 'Ann')
      const view = ({ ann }: Answers) => waiting(h('main', null, h(Page, { of: ann }), 'end'))
      const sent = await renderToString(view(onServer()))
      server = false
      page.el.innerHTML = sent
      const nodes = elements()
      await act(() => void hydrate(page.el, view(onServer())))
      expect(html()).toBe('<main><p>Ann</p>end</main>')
      expect(areSame(elements(), nodes)).toBe(true)
      expect(said).toEqual([])
    })

    it('a layout effect finds only what the browser shows, also in an app that Pyreon itself hydrates', async () => {
      const Page = ({ of }: { of: Promise<string> }) => {
        const name = use(of)
        useLayoutEffect(() => void page.log.push(page.el.innerHTML.replace('<!---->', '')))

        return name === 'Ann' ? [h('p', null, name), h('u', null, 'x')] : h('p', null, name)
      }
      page.el.innerHTML = await renderToString(h(Page, { of: Promise.resolve('Ann') }))
      expect(html()).toBe('<p>Ann</p><u>x</u>')
      const of = Object.assign(Promise.resolve('Eve'), { status: 'fulfilled', value: 'Eve' })
      let end!: () => void
      await act(() => (end = hydrateRoot(page.el, h(Page, { of }))))
      expect(page.log).toEqual(['<p>Eve</p>'])
      expect(html()).toBe('<p>Eve</p>')
      end()
      expect(html()).toBe('')
    })

    it.each<[string, (page: VNode) => VNode, string]>([
      ['alone', (name) => h('main', null, name), '<main><p>Ann</p></main>'],
      ['in a boundary', (name) => waiting(h('main', null, name)), '<main><p>Ann</p></main>'],
      ['before another', (name) => waiting(h('main', null, name, h('u', null, 'end'))), '<main><p>Ann</p><u>end</u></main>'],
      ['after another', (name) => waiting(h('main', null, h('u', null, 'end'), name)), '<main><u>end</u><p>Ann</p></main>'],
    ])('on the server the answer was there already, %s: it is shown once', async (_where, view, expected) => {
      let server = true
      const Page = ({ of }: { of: Promise<string> }) => h('p', null, server ? 'Ann' : use(of))
      const all = ({ ann }: Answers) => view(h(Page, { of: ann }))
      const sent = await renderToString(all(onServer()))
      expect(sent).not.toContain('<!--$--><p>')
      server = false
      const { ann } = await open(all, sent)
      await act(() => ann.answer('Ann'))
      expect(html()).toBe(expected)
    })

    it('a page that asks no promise has no marks', async () => {
      const Theme = createContext('dark')
      const Plain = () => h('p', null, use(Theme))
      expect(await renderToString(h('main', null, 'a', h(Plain), h(Fragment, null, 'b', h(Plain))))).toBe('<main>a<p>dark</p>b<p>dark</p></main>')
    })
  })
}
