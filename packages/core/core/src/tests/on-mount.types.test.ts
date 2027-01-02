// What a callback of `onMount` may return. These are TYPE assertions: the file failing to typecheck IS the failure.

import { describe, expect, it } from 'vitest'
import { onMount } from '../lifecycle'

/** Only its types are checked: outside a component `onMount` would warn. */
const typesOnly = (_check: () => void): void => expect(true).toBe(true)
const load = async (): Promise<string> => 'data'

describe('onMount types', () => {
  it('nothing, a cleanup function, or the promise of an async callback', () => {
    typesOnly(() => {
      onMount(() => {})
      onMount(() => () => {})
      onMount(() => (Math.random() > 0.5 ? () => {} : undefined))
      onMount(async () => {
        await load()
      })
    })
  })

  it('not a cleanup function from an async callback: it would never run', () => {
    typesOnly(() => {
      // @ts-expect-error -- a promise of a cleanup function
      onMount(async () => {
        await load()

        return () => {}
      })
    })
  })

  it('not another value', () => {
    typesOnly(() => {
      // @ts-expect-error -- a boolean
      onMount(() => Math.random() > 0.5)
      // @ts-expect-error -- data that nobody reads
      onMount(() => load())
    })
  })
})
