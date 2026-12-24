/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** `use(promise)`. The expected texts are what React 19.3.1 and Preact 11.3 show for the same steps. */
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, onUnmount, Suspense, UserScope } from '@pyreon/core'
import { effect, resetScope, signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import type { CompatLayer } from './layer'
import { question, type Setter, stage } from './stage'
import { serverUseCases } from './use-on-server-cases'
import { ownPromiseCases } from './use-own-promise-cases'

export function useCases(layer: CompatLayer): void {
  const { act, createContext, Fragment, h, memo, use, useContext, useEffect, useLayoutEffect, useState } = layer
  const { page, html, show } = stage(layer)
  const waiting = (...children: VNodeChild[]): VNode => h(Suspense as ComponentFn, { fallback: h('i', null, 'wait') }, ...children)
  const Name = ({ of }: { of: Promise<string> }) => h('p', null, use(of))

  describe('use(promise)', () => {
    it('ends what a body that waits had set up, and what the page still shows goes on', async () => {
      const outside = signal(0)
      const name = question()
      const Page = ({ of }: { of?: Promise<string> }) => {
        const text = of ? 'new' : 'old'
        effect(() => {
          page.log.push(`${text} ${outside()}`)
        })
        onUnmount(() => page.log.push(`${text} ends`))

        return h('p', null, of ? use(of) : text)
      }
      await show([() => waiting(h(Page, {})), () => waiting(h(Page, { of: name.promise }))])
      expect(page.log.splice(0)).toEqual(['old 0', '|', 'new 0', 'new ends'])
      await act(() => outside.set(1))
      expect(page.log.splice(0)).toEqual(['old 1'])
      await act(() => name.answer('Ada'))
      expect(html()).toBe('<p>Ada</p>')
      expect(page.log.splice(0)).toEqual(['new 1', 'old ends'])
      await act(() => outside.set(2))
      expect(page.log).toEqual(['new 2'])
    })

    it('shows the fallback, then the value', async () => {
      const name = question()
      await show([() => h('main', null, waiting(h(Name, { of: name.promise }), h('b', null, 'x')), 'rest')])
      expect(html()).toBe('<main><i>wait</i>rest</main>')
      await act(() => name.answer('Ann'))
      expect(html()).toBe('<main><p>Ann</p><b>x</b>rest</main>')
    })

    it('keeps the state above it, and waits again for another promise', async () => {
      const ann = question()
      const bob = question()
      let next!: () => void
      const Page = () => {
        const [clicks, set] = useState(0)
        next = () => set((n) => n + 1)

        return h('p', null, `${clicks} ${use(clicks < 2 ? ann.promise : bob.promise)}`)
      }
      await show([() => waiting(h(Page))])
      await act(() => ann.answer('Ann'))
      expect(html()).toBe('<p>0 Ann</p>')
      await act(next)
      expect(html()).toBe('<p>1 Ann</p>')
      await act(next)
      expect(html()).toBe('<i>wait</i>')
      await act(() => bob.answer('Bob'))
      expect(html()).toBe('<p>2 Bob</p>')
    })

    it('two in one component leave the same fallback on the page', async () => {
      const one = question()
      const two = question()
      const Both = () => h('p', null, `${use(one.promise)} ${use(two.promise)}`)
      await show([() => waiting(h(Both))])
      const fallback = page.el.querySelector('i')
      expect(fallback).toBeTruthy()
      await act(() => one.answer('Ann'))
      expect(page.el.querySelector('i') === fallback).toBe(true)
      await act(() => two.answer('Eve'))
      expect(html()).toBe('<p>Ann Eve</p>')
    })

    it('an effect above it runs once, when the component is there', async () => {
      const name = question()
      const Page = () => {
        useEffect(() => {
          page.log.push('effect')

          return () => page.log.push('end')
        }, [])
        const value = use(name.promise)
        useLayoutEffect(() => void page.log.push(`layout ${value}`), [value])

        return h('p', null, value)
      }
      const tree = await show([() => waiting(h(Page))])
      expect(page.log).toEqual([])
      await act(() => name.answer('Ann'))
      expect(page.log).toEqual(['layout Ann', 'effect'])
      tree.unmount()
      expect(page.log).toEqual(['layout Ann', 'effect', 'end'])
    })

    it('an error goes to the nearest boundary', async () => {
      const name = question()
      const fallback = (error: unknown) => `caught ${(error as Error).message}`
      await show([() => h(ErrorBoundary, { fallback }, waiting(h(Name, { of: name.promise })))])
      await act(() => name.fail(new Error('no')))
      expect(html()).toBe('caught no')
    })

    it('needs no boundary', async () => {
      const name = question()
      await show([() => h('main', null, h(Name, { of: name.promise }), 'rest')])
      expect(html()).toBe('<main>rest</main>')
      await act(() => name.answer('Ann'))
      expect(html()).toBe('<main><p>Ann</p>rest</main>')
    })

    it('a component that is gone when the value comes', async () => {
      const name = question()
      await show([() => waiting(h(Name, { of: name.promise })), () => waiting(h('u', null, 'gone'))])
      await act(() => name.answer('Ann'))
      expect(html()).toBe('<u>gone</u>')
    })

    it('a component that is gone before the value comes keeps nobody waiting', async () => {
      const gone = question()
      const other = question()
      const view = (first: VNodeChild, ...rest: VNodeChild[]) => () => waiting(h('main', null, first, ...rest))
      const texts: string[] = []
      const next = h('u', null, 'next')
      await show(
        [
          view(h(Name, { of: gone.promise })),
          view(next),
          view(h(Name, { of: gone.promise }), h(Name, { of: other.promise })),
          view(next, h(Name, { of: other.promise })),
        ],
        () => texts.push(html()),
      )
      expect(texts).toEqual(['<i>wait</i>', '<main><u>next</u></main>', '<i>wait</i>', '<i>wait</i>'])
      await act(() => gone.answer('Ann'))
      expect(html()).toBe('<i>wait</i>')
      await act(() => other.answer('Bob'))
      expect(html()).toBe('<main><u>next</u><p>Bob</p></main>')
    })

    it('a body that asks no longer is shown at once, and one that asks again waits again', async () => {
      const never = question()
      let ask!: Setter<boolean>
      const Page = () => {
        const [on, set] = useState(true)
        ask = set

        return h('p', null, on ? use(never.promise) : 'no question')
      }
      await show([() => waiting(h('main', null, h(Page)))])
      expect(html()).toBe('<i>wait</i>')
      await act(() => ask(false))
      expect(html()).toBe('<main><p>no question</p></main>')
      await act(() => ask(true))
      expect(html()).toBe('<i>wait</i>')
      await act(() => never.answer('late'))
      expect(html()).toBe('<main><p>late</p></main>')
    })

    it('a body that catches the first question and asks a second one keeps nobody waiting once it is gone', async () => {
      const first = question()
      const second = question()
      const Page = () => {
        try {
          use(first.promise)
        } catch {
          // Asks the next one.
        }

        return h('p', null, use(second.promise))
      }
      await show([() => waiting(h('main', null, h(Page))), () => waiting(h('main', null, h('u', null, 'next')))])
      expect(html()).toBe('<main><u>next</u></main>')
    })

    it('a memo() waits on when its parent renders again, and no longer when it shows its last render', async () => {
      const name = question()
      const Page = memo(({ of }: { of?: Promise<string> }) => h('p', null, of ? use(of) : 'nobody'))
      const view = (n: number, of?: Promise<string>) => () => waiting(h('main', null, h(Page, of ? { of } : {}), n))
      const texts: string[] = []
      await show(
        [view(0), view(1, name.promise), view(2, name.promise), view(3), view(4, name.promise)],
        () => texts.push(html()),
      )
      expect(texts).toEqual(['<main><p>nobody</p>0</main>', '<i>wait</i>', '<i>wait</i>', '<main><p>nobody</p>3</main>', '<i>wait</i>'])
      await act(() => name.answer('Ann'))
      expect(html()).toBe('<main><p>Ann</p>4</main>')
    })

    it('a component below <UserScope> keeps nobody waiting after a sign-out', async () => {
      const never = question()
      let user = 'anna'
      const Page = () => h('p', null, user === 'anna' ? use(never.promise) : user)
      await show([() => waiting(h('main', null, h(UserScope, {}, h(Page))))])
      expect(html()).toBe('<i>wait</i>')
      user = 'bert'
      await act(() => {})
      await resetScope('user')
      await act(() => {})
      expect(html()).toBe('<main><p>bert</p></main>')
    })

    it('takes a value at once that a library put on the promise', async () => {
      const promise = Object.assign(Promise.resolve('late'), { status: 'fulfilled', value: 'Ann' })
      await show([() => waiting(h(Name, { of: promise }))])
      expect(html()).toBe('<p>Ann</p>')
    })

    it('works in memo(), in a condition and before other hooks', async () => {
      const name = question()
      const Theme = createContext('light')
      const Page = memo(({ on }: { on: boolean }) => {
        const value = on ? use(name.promise) : use(Theme)

        return h(Fragment, null, h('p', null, `${value} ${useContext(Theme)}`))
      })
      const view = (on: boolean) => () => h(Theme.Provider, { value: 'dark' }, waiting(h(Page, { on })))
      await show([view(false), view(true)], (i) => {
        expect(html()).toBe(['<p>dark dark</p>', '<i>wait</i>'][i])
      })
      await act(() => name.answer('Ann'))
      expect(html()).toBe('<p>Ann dark</p>')
    })
  })

  serverUseCases(layer)
  ownPromiseCases(layer)
}
