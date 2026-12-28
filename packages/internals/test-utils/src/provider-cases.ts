/** A provider shows its children as they are, and as they change: the rows every provider of ours runs. */
import { h, onMount, onUnmount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it } from 'vitest'

/** `around` puts the children into the provider, given with a client, an instance, … of its own. */
export function providerCases(name: string, around: (children: VNodeChild) => VNodeChild): void {
  describe(`${name} and its children`, () => {
    const ends: (() => void)[] = []
    const log: string[] = []
    afterEach(() => {
      for (const end of ends.splice(0)) end()
      log.length = 0
      document.body.innerHTML = ''
    })
    const Part = (props: { name: string }) => {
      log.push(`+${props.name}`)
      onMount(() => void log.push(`mounted ${props.name}`))
      onUnmount(() => log.push(`-${props.name}`))

      return h('p', null, props.name)
    }
    const page = () => document.body.appendChild(document.createElement('div'))
    /** As `<Provider>{user() ? <App /> : <Login />}</Provider>` compiles. */
    const switching = (user: () => unknown) => around(() => (user() ? h(Part, { name: 'app' }) : h(Part, { name: 'login' })))

    it('switch after the mount, each built once', () => {
      const user = signal<string | null>(null)
      const host = page()
      ends.push(mount(switching(user), host))
      expect(host.textContent).toBe('login')
      expect(log).toEqual(['+login', 'mounted login'])
      user.set('ada')
      expect(host.textContent).toBe('app')
      // Signed out below the provider, which stays.
      user.set(null)
      expect(host.textContent).toBe('login')
      expect(log).toContain('-app')
      expect(log.filter((line) => line.startsWith('+'))).toEqual(['+login', '+app', '+login'])
    })

    it('switch on a page of the server, whose elements stay', async () => {
      const user = signal<string | null>('ada')
      const host = page()
      host.innerHTML = await renderToString(switching(user) as never)
      expect(host.textContent).toBe('app')
      const served = host.querySelector('p')
      log.length = 0
      ends.push(hydrateRoot(host, switching(user) as never))
      expect(host.querySelector('p')).toBe(served)
      expect(log.filter((line) => line.startsWith('+'))).toEqual(['+app'])
      user.set(null)
      expect(host.textContent).toBe('login')
      expect(host.querySelectorAll('p')).toHaveLength(1)
    })

    it('add nothing to the page when they are no function', async () => {
      const bare = await renderToString(h(() => h('p', null, 'one'), null))
      expect(await renderToString(around(h('p', null, 'one')) as never)).toBe(bare)
      const host = page()
      ends.push(mount(around(h('p', null, 'one')), host))
      expect(host.innerHTML).toBe('<p>one</p>')
    })

    it('may be missing', () => {
      const host = page()
      ends.push(mount(around(undefined), host))
      expect(host.textContent).toBe('')
    })
  })
}
