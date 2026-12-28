/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** `use(promise)` with a promise that the body makes itself: a new one each time it runs. */
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, Suspense } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { beforeEach, describe, expect, it } from 'vitest'
import { serverRenderers } from '../server'
import { spyOnErrors } from '../reported-errors'
import type { CompatLayer } from './layer'
import { areSame, broken, question, type Setter, stage } from './stage'

export function ownPromiseCases(layer: CompatLayer): void {
  const { act, createContext, h, hydrate, use, useState } = layer
  const { page, html, show } = stage(layer)
  const waiting = (...children: VNodeChild[]): VNode => h(Suspense as ComponentFn, { fallback: h('i', null, 'wait') }, ...children)
  const Theme = createContext('dark')

  /** Every question by its name, in the order it was asked. */
  let asked: Record<string, ReturnType<typeof question<string>>[]> = {}
  let answer: (name: string, of: ReturnType<typeof question<string>>) => void
  /** Who gives an answer at once. In a browser the case does it. */
  const byServer = (name: string, { answer: yes, fail }: ReturnType<typeof question<string>>) =>
    void setTimeout(() => (name === 'bad' ? fail(new Error('no answer')) : yes(name)), 1)
  const counts = () => Object.fromEntries(Object.entries(asked).map(([name, list]) => [name, list.length]))

  function ask(name: string): Promise<string> {
    const list = (asked[name] ??= [])
    if (list.length === 100) broken('asked too often')
    const one = question()
    list.push(one)
    answer(name, one)

    return one.promise
  }

  beforeEach(() => {
    asked = {}
    answer = () => {}
  })

  const One = ({ name = 'ann' }: { name?: string }) => h('p', null, use(ask(name)))
  const Two = () => {
    const first = use(ask('ann'))
    const theme = use(Theme)

    return h('p', null, `${first} ${theme} ${use(ask(`friend of ${first}`))}`)
  }
  const Sometimes = () => {
    const first = use(ask('ann'))
    if (first !== 'ann') return h('p', null, use(ask('nobody')))

    return h('p', null, `${first} ${use(ask('bob'))}`)
  }
  const Mail = () => h('p', null, 'mail')
  /** Renders a tree of its own between its two promises. */
  const Sends = () => {
    const first = use(ask('ann'))
    void renderToString(h(Mail))

    return h('p', null, `${first} ${use(ask('bob'))}`)
  }
  /** Loads page 0, then the next one as soon as it has an answer, up to `last`. */
  const Pages = ({ last }: { last: number }) => {
    const [n, setN] = useState(0)
    const text = use(ask(`page ${n}`))
    if (n < last) setN(n + 1)

    return h('p', null, `${n}: ${text}`)
  }
  const views: [what: string, view: () => VNode, expected: string, calls: Record<string, number>][] = [
    ['one', () => h(One), '<p>ann</p>', { ann: 2 }],
    ['one that needs the answer of another', () => h(Two), '<p>ann dark friend of ann</p>', { ann: 3, 'friend of ann': 2 }],
    ['one in a condition', () => h(Sometimes), '<p>ann bob</p>', { ann: 3, bob: 2 }],
    ['one after a render of its own', () => h(Sends), '<p>ann bob</p>', { ann: 3, bob: 2 }],
  ]

  describe.each(serverRenderers(h as Parameters<typeof serverRenderers>[0]))(
    'use(promise) with a promise of the body, in %s',
    (_name, render) => {
      beforeEach(() => {
        answer = byServer
      })

      it.each(views)('%s: the first answer counts', async (_what, view, expected, calls) => {
        expect(await render(view)).toContain(expected)
        expect(counts()).toEqual(calls)
        asked = {}
        expect(await render(() => waiting(h('main', null, view())))).toContain(expected)
        expect(counts()).toEqual(calls)
      })

      it('an error of the second goes to the error boundary', async () => {
        const errors = spyOnErrors()
        const Bad = () => h('p', null, `${use(ask('ann'))} ${use(ask('bad'))}`)
        const fallback = (error: unknown) => h('b', null, (error as Error).message)
        expect(await render(() => h(ErrorBoundary, { fallback, children: h(Bad) }))).toContain('<b>no answer</b>')
        expect(counts()).toEqual({ ann: 3, bad: 2 })
        errors.mockRestore()
      })

      it('a state that the body sets asks anew', async () => {
        const Sets = () => {
          const [name, setName] = useState('ann')
          if (name === 'ann') setName('bob')

          return h('p', null, use(ask(name)))
        }
        expect(await render(() => h(Sets))).toContain('<p>bob</p>')
        expect(counts()).toEqual({ ann: 1, bob: 2 })

        asked = {}
        const SetsLater = () => {
          const [name, setName] = useState('ann')
          const text = use(ask(name))
          if (name === 'ann') setName('bob')

          return h('p', null, text)
        }
        expect(await render(() => h(SetsLater))).toContain('<p>bob</p>')
        expect(counts()).toEqual({ ann: 2, bob: 2 })
      })

      /** What a render that fails says: it rejects, or reports the error and goes on. */
      async function failure(view: () => VNode): Promise<string> {
        const errors = spyOnErrors()
        const said = await render(view).then(
          () => errors.mock.calls.flat().join(' '),
          (error: Error) => error.message,
        )
        errors.mockRestore()

        return said
      }

      it('a body that sets a state in every run comes to an end', async () => {
        const Always = () => {
          const [n, setN] = useState(0)
          setN(n + 1)

          return h('p', null, use(ask('ann')))
        }
        expect(await failure(() => h(Always))).toContain('[Pyreon] Too many re-renders')
        expect(counts()).toEqual({ ann: 51 })
      })

      it.each([10, 30, 50])('a body that loads %i pages, one after the other, shows the answer of the last', async (last) => {
        expect(await render(() => h(Pages, { last }))).toContain(`<p>${last}: page ${last}</p>`)
        expect(asked[`page ${last}`]).toHaveLength(2)
      })

      it('a body that loads more than 50 fails, and shows no older answer', async () => {
        expect(await failure(() => h(Pages, { last: 51 }))).toContain('[Pyreon] Too many re-renders')
        const fallback = (error: unknown) => h('b', null, (error as Error).message.slice(9, 28))
        const errors = spyOnErrors()
        const sent = await render(() => h(ErrorBoundary, { fallback, children: h(Pages, { last: 51 }) }))
        errors.mockRestore()
        expect(sent).toContain('<b>Too many re-renders</b>')
        expect(sent).not.toContain('<p>')
      })
    },
  )

  describe('use(promise) with a promise of the body, in the browser', () => {
    /** Answers all that is open, until nobody asks any more. */
    async function answerAll(): Promise<void> {
      for (let before = -1; before !== Object.values(asked).flat().length; ) {
        before = Object.values(asked).flat().length
        await act(() => Object.entries(asked).forEach(([name, list]) => list.forEach((one) => one.answer(name))))
      }
    }

    it.each(views)('%s: the first answer counts', async (_what, view, expected, calls) => {
      await show([() => waiting(view())])
      expect(html()).toBe('<i>wait</i>')
      await answerAll()
      expect(html()).toBe(expected)
      expect(counts()).toEqual(calls)
    })

    it.each(views)('%s, on a page of the server: the elements stay', async (_what, view, expected, calls) => {
      answer = byServer
      page.el.innerHTML = await renderToString(waiting(view()))
      answer = () => {}
      asked = {}
      const sent = [...page.el.querySelectorAll('*')]
      await act(() => void hydrate(page.el, waiting(view())))
      await answerAll()
      expect(html()).toBe(expected)
      expect(counts()).toEqual(calls)
      expect(areSame(page.el.querySelectorAll('*'), sent)).toBe(true)
    })

    it('a body that loads 60 pages, one after the other, shows the answer of the last', async () => {
      await show([() => waiting(h(Pages, { last: 60 }))])
      await answerAll()
      expect(html()).toBe('<p>60: page 60</p>')
    })

    it('a promise that comes as a prop while the component waits is the one that counts', async () => {
      const ann = question()
      const bob = question()
      const Name = ({ of }: { of: Promise<string> }) => h('p', null, use(of))
      await show([() => waiting(h(Name, { of: ann.promise })), () => waiting(h(Name, { of: bob.promise }))])
      await act(() => ann.answer('Ann'))
      expect(html()).toBe('<i>wait</i>')
      await act(() => bob.answer('Bob'))
      expect(html()).toBe('<p>Bob</p>')
    })

    it('another prop or another state asks anew, while it waits and after it', async () => {
      let set!: Setter<string>
      const Own = () => {
        const [name, setName] = useState('bob')
        set = setName

        return h('p', null, use(ask(name)))
      }
      await show([() => waiting(h(One, { name: 'ann' }), h(Own)), () => waiting(h(One, { name: 'eve' }), h(Own))])
      await act(() => set('kim'))
      for (const name of ['eve', 'kim']) await act(() => asked[name]![0]!.answer(name))
      expect(html()).toBe('<p>eve</p><p>kim</p>')
      // Nobody waits for these any more.
      await act(() => ['ann', 'bob'].forEach((name) => asked[name]![0]!.answer(name)))
      expect(html()).toBe('<p>eve</p><p>kim</p>')
      await act(() => set('lea'))
      expect(html()).toBe('<i>wait</i>')
      await answerAll()
      expect(html()).toBe('<p>eve</p><p>lea</p>')
    })
  })
}
