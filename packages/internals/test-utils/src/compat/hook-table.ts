/** A table for the hooks of Pyreon in a body that runs again with every state. The packages bring the rows, and a layer. */
import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { expect } from 'vitest'

const wait = (ms = 15): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** What the table needs of `@pyreon/react-compat`. */
export interface HookTableLayer {
  useState: (first: number) => [number, (next: number) => void]
  jsx: (type: (props: object) => VNodeChild, props: Record<string, unknown>) => unknown
}

/** One hook in a body. `n` is what the state of the component is in this run. */
export interface HookRow<T> {
  use: (n: number, log: string[]) => T
  /** What stays the same over the runs, when it is not the whole of `made`. */
  kept?: (made: T) => unknown
  /** What the body reads: a change of it runs the body again. */
  read: (made: T) => unknown
  /** What a person does. It has to be there after the runs that follow. */
  act?: (made: T, log: string[]) => unknown
  /** And after one more run, which is number 3. */
  later?: (made: T, log: string[]) => unknown
  /** What `read` gives in the end. */
  shown: unknown
  /** What the functions among the options have told: each names the run it is from. */
  log?: string[]
}

export const hookRow = <T>(name: string, of: HookRow<T>): [string, HookRow<unknown>] => [name, of as unknown as HookRow<unknown>]

/** More runs than any of them needs, and far fewer than a body that never rests has in the time of a test. */
const MOST_RUNS = 20

/** Run it three times, act, run it once more. `around` puts the page into what the hooks need above it: a client, a router. */
export async function runHookRow(
  { useState, jsx }: HookTableLayer,
  { use, kept = (made) => made, read, act, later, shown, log: told = [] }: HookRow<unknown>,
  around: (page: VNodeChild) => VNodeChild = (page) => page,
): Promise<void> {
  const log: string[] = []
  const seen = new Set<unknown>()
  let runs = 0
  let last: unknown
  let made: unknown
  let change = (_: number): void => {}
  const Page = (): VNodeChild => {
    if (++runs > 200) throw new Error('[Pyreon] This body never rests.')
    const [n, setN] = useState(0)
    change = setN
    made = use(n, log)
    seen.add(kept(made))
    last = read(made)

    return JSON.stringify([n, last])
  }
  const root = document.createElement('div')
  const stop = mount(around(jsx(Page, {}) as VNodeChild), root)
  await wait()
  for (const n of [1, 2]) {
    change(n)
    await wait()
  }
  await act?.(made, log)
  await wait(40)
  if (later) {
    change(3)
    await wait()
    await later(made, log)
    await wait(40)
  }

  expect({ shown: last, log, objects: seen.size, page: root.textContent }).toEqual({
    shown,
    log: told,
    objects: 1,
    page: JSON.stringify([later ? 3 : 2, shown]),
  })
  expect(runs).toBeLessThan(MOST_RUNS)
  stop()
}
