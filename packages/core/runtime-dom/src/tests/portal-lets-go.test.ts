/**
 * What a Portal holds ends with it. Core keeps a list of the live Portals by
 * target, for hydration: a target and a Portal that are gone must not stay in
 * it. Needs `--expose-gc` (in the vitest config of this package).
 */
import { h, Portal } from '@pyreon/core'
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '../index'

const MANY = 40

/** How many of `refs` are gone after a collection. Of many, because a frame of the test can hold a single one. */
async function gone(refs: WeakRef<object>[]): Promise<number> {
  const { gc } = globalThis as { gc?: () => void }
  if (!gc) throw new Error('this test needs --expose-gc')
  for (let i = 0; i < 5; i++) {
    gc()
    await new Promise((resolve) => setTimeout(resolve))
  }

  return refs.filter((ref) => ref.deref() === undefined).length
}

/** Mounts a Portal into `target`. Gives what ends it, and its start comment. */
function open(target: Element): { end: () => void; start: WeakRef<object> } {
  const end = mount(h(Portal, { target, children: 'content' }), document.createElement('div'))
  const start = [...target.childNodes].findLast((node) => node.nodeValue === 'portal')!

  return { end, start: new WeakRef(start) }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a Portal that is gone', () => {
  it('lets go of a target that is gone too', async () => {
    const targets = Array.from({ length: MANY }, () => {
      const target = document.createElement('div')
      open(target).end()

      return new WeakRef<object>(target)
    })

    expect(await gone(targets)).toBeGreaterThan(MANY / 2)
  })

  it('leaves nothing with a target that stays, as long as another Portal is in it', async () => {
    const { end } = open(document.body)
    const starts = Array.from({ length: MANY }, () => {
      const one = open(document.body)
      one.end()

      return one.start
    })

    expect(await gone(starts)).toBeGreaterThan(MANY / 2)
    expect(document.body.textContent).toBe('content')
    end()
  })
})
