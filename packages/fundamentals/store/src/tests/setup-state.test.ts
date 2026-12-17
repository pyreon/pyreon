/**
 * #5164: a store records its `setup()` state (`SETUP_STATE`) only in a scoped
 * registry (a server request's, or a provider's), the stores a server sends;
 * the process default a browser page uses records nothing, so a page pays
 * nothing for it. The value is recorded with its JSON at creation, so a later
 * in-place mutation still shows as a change.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { SETUP_STATE } from '../hydration'
import { defineStore, resetAllStores, setStoreRegistryProvider, signal } from '../index'

const useList = defineStore('setup-state-list', () => ({ items: signal<string[]>(['a']), n: signal(1) }))
const usePrivate = defineStore('setup-state-private', () => ({ token: signal('t') }), { ssr: false })

type Recorded = Record<string, { value: unknown; json: string | undefined }> | undefined
const recorded = (api: object): Recorded => (api as { [SETUP_STATE]?: Recorded })[SETUP_STATE]

let scoped: Map<string, unknown> | undefined

afterEach(() => {
  scoped = undefined
  resetAllStores()
})

setStoreRegistryProvider(() => scoped)

describe('SETUP_STATE (#5164)', () => {
  it('is not recorded for a store of the process-default registry', () => {
    expect(recorded(useList())).toBeUndefined()
  })

  it('is recorded, with its JSON, for a store of a scoped registry', () => {
    scoped = new Map()
    const api = useList()
    expect(recorded(api)).toEqual({ items: { value: ['a'], json: '["a"]' }, n: { value: 1, json: '1' } })
    api.store.items().push('b')
    expect(recorded(api)?.items?.json).toBe('["a"]')
  })

  it('is never recorded for an ssr: false store', () => {
    scoped = new Map()
    expect(recorded(usePrivate())).toBeUndefined()
  })
})
