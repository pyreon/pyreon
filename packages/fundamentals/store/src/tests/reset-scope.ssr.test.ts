// @vitest-environment node
/** `resetScope()` on a server clears the stores of the request it is called in, never those of another. */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { defineStore, dehydrateStores, signal } from '../index'

const useUser = defineStore('reset-user', () => ({ name: signal('nobody') }))

describe('resetScope() with two requests at the same time', () => {
  it('leaves the other request alone', async () => {
    let signedOut!: () => void
    const wait = new Promise<void>((r) => (signedOut = r))

    const ada = runWithRequestContext(async () => {
      useUser().store.name.set('Ada')
      await Promise.resolve()
      await resetScope('user')
      signedOut()

      return { html: await renderToString(h(() => h('p', null, useUser().store.name()), null)), sent: dehydrateStores() }
    })
    const bob = runWithRequestContext(async () => {
      useUser().store.name.set('Bob')
      await wait

      return { html: await renderToString(h(() => h('p', null, useUser().store.name()), null)), sent: dehydrateStores() }
    })

    expect(await ada).toEqual({ html: '<p>nobody</p>', sent: { 'reset-user': { name: 'nobody' } } })
    expect(await bob).toEqual({ html: '<p>Bob</p>', sent: { 'reset-user': { name: 'Bob' } } })
  })

  it('leaves the value of a signal that a store shares with other requests', async () => {
    const rates = signal('of the start')
    const useRates = defineStore('reset-rates', () => ({ rates }))
    await runWithRequestContext(async () => {
      useRates()
      rates.set('of today')
      await resetScope('user')
    })
    expect(rates()).toBe('of today')
  })

  it('refuses to run outside a request, where the state belongs to nobody', async () => {
    useUser().store.name.set('shared')
    await expect(resetScope('user')).rejects.toThrow('[Pyreon] resetScope(\'user\') was called on a server outside a request')
    expect(useUser().store.name()).toBe('shared')
  })
})
