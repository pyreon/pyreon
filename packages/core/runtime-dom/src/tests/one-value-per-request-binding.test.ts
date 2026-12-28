import { createContext, h, provide, useContext, type VNodeChild } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, test } from 'vitest'
import { compilePlainModule, mountComponent } from './plain-harness'

/**
 * One process that renders on the server and mounts a DOM tree (a test, a
 * prerender with a DOM): a compiled binding over a module-level computed that
 * reads the request follows the computed.
 */
const User = createContext('nobody')

const As = (p: { user: string; children?: VNodeChild }): VNodeChild => {
  provide(User, p.user)
  return p.children
}

const serverRender = (user: string, read: () => string): Promise<string> =>
  renderToString(
    h(
      As,
      { user },
      h(() => h('p', null, read), null),
    ),
  )

function setup() {
  const greeting = signal('hi')
  const name = computed(() => `${greeting()} ${useContext(User)}`)
  const { exports, code } = compilePlainModule<{ App: unknown }>(
    'export const App = () => <div><p>{name()}</p></div>',
    ['App'],
    { name },
  )

  return { greeting, name, App: exports.App, code }
}

describe('a compiled text binding over a computed with one value per request', () => {
  test('updates after a server render, alone and beside a second binding', async () => {
    const { greeting, name, App, code } = setup()
    expect(code).toContain('_bindText(name')
    expect(await serverRender('anna', name)).toContain('hi anna')

    const first = mountComponent(App)
    expect(first.container.textContent).toBe('hi nobody')
    greeting.set('hello')
    expect(first.container.textContent).toBe('hello nobody')

    const second = mountComponent(App)
    greeting.set('hey')
    expect(first.container.textContent).toBe('hey nobody')
    expect(second.container.textContent).toBe('hey nobody')

    second.cleanup()
    expect(await serverRender('ben', name)).toContain('hey ben')
    greeting.set('bye')
    expect(first.container.textContent).toBe('bye nobody')
    first.cleanup()
  })

  test('is told once per change, however many requests and reads came before, and not after dispose()', async () => {
    const { greeting, name } = setup()
    let told = 0
    name.direct(() => {
      told++
      name()
    })
    for (let i = 0; i < 5; i++) {
      await serverRender(`user-${i}`, name)
      name()
    }
    told = 0
    greeting.set('hello')
    expect(told).toBe(1)
    greeting.set('hey')
    expect(told).toBe(2)

    name.dispose()
    greeting.set('bye')
    expect(told).toBe(2)
  })
})
