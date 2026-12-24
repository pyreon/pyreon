import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import type { Root } from '@pyreon/runtime-dom/compat'
import { afterEach, beforeEach } from 'vitest'
import type { CompatLayer } from './layer'

export type Setter<T> = (value: T | ((before: T) => T)) => void

export interface NamedProps {
  name: string
}

/** The error of an app: not one of Pyreon's. */
export function broken(message: string): never {
  throw new Error(message)
}

/** The nodes themselves are still there: `toEqual` takes an equal one for the same. */
export function areSame(now: Iterable<Element>, before: readonly Element[]): boolean {
  const list = [...now]

  return list.length === before.length && list.every((el, i) => el === before[i])
}

/** A promise that the case answers. */
export function question<T = string>() {
  let answer!: (value: T) => void
  let fail!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    answer = yes
    fail = no
  })

  return { promise, answer, fail }
}

/** What is in `el`, without the renderer's comments. */
export function shownIn(el: Element): string {
  const copy = el.cloneNode(true) as Element
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT)
  const comments: Comment[] = []
  while (walker.nextNode()) comments.push(walker.currentNode as Comment)
  for (const comment of comments) comment.remove()

  return copy.innerHTML
}

/** The page of a case, what its components logged, and components that log. */
export function stage(layer: Pick<CompatLayer, 'act' | 'h' | 'root' | 'useEffect' | 'useState'>) {
  const { act, h, root, useEffect, useState } = layer
  const page = {
    el: null as unknown as HTMLElement,
    log: [] as string[],
    /** The number of the last {@link counted} instance. */
    ids: 0,
  }

  beforeEach(() => {
    page.el = document.createElement('div')
    document.body.append(page.el)
    page.log = []
    page.ids = 0
  })

  afterEach(() => page.el.remove())

  /** `<i>` with its name and a number that stays as long as the instance does. */
  const counted = (): ComponentFn<NamedProps> =>
    function Counted({ name }) {
      const [id] = useState(() => ++page.ids)
      useEffect(() => {
        page.log.push(`+${name}${id}`)

        return () => page.log.push(`-${name}${id}`)
      }, [])

      return h('i', null, `${name}${id}`)
    }

  const A = counted()
  const B = counted()

  return {
    page,
    a: (name = 'a', key?: string): VNode => h(A, key ? { name, key } : { name }),
    b: (name = 'b', key?: string): VNode => h(B, key ? { name, key } : { name }),
    div: (...children: VNodeChild[]): VNode => h('div', null, ...children),

    /** What is on the page, without the renderer's comments. */
    html: (): string => shownIn(page.el),

    /** Shows one view after the other, all from the same component. */
    async show(views: (() => VNodeChild)[], after?: (index: number) => void): Promise<Root> {
      let set!: Setter<number>
      const tree = root(page.el)
      const Parent = () => {
        const [i, setI] = useState(0)
        set = setI

        return views[i]!()
      }
      await act(() => tree.render(h(Parent)))
      after?.(0)
      for (let i = 1; i < views.length; i++) {
        page.log.push('|')
        await act(() => set(i))
        after?.(i)
      }

      return tree
    },
  }
}
