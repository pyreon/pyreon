import { h, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { expect, test } from 'vitest'
import { onBeforeRouteUpdate, RouterProvider, RouterView, useBlocker } from '../index'
import { createRouter } from '../router'

/** Guards and blockers of components that unmount or mount again while a navigation waits. */
export function componentCases(): void {
  test('a guard that goes with its component does not take the next one with it', async () => {
    const shown = signal(true)
    const asked: string[] = []
    const Part = () => {
      onBeforeRouteUpdate(async () => {
        asked.push('part')
        await Promise.resolve()
        shown.set(false)
      })

      return h('i', null, 'part')
    }
    const Section = () => h('main', null, h(Show, { when: () => shown() }, h(Part, null)), h(RouterView, {}))
    const router = createRouter({
      mode: 'memory',
      url: '/s/open',
      routes: [
        {
          path: '/s',
          component: Section,
          children: [
            { path: 'open', component: () => h('b', null, 'open') },
            { path: 'private', component: () => h('b', null, 'private') },
          ],
        },
      ],
    })
    await router.isReady()
    const el = document.createElement('div')
    document.body.append(el)
    const end = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    // After the part's own guard, so the part going away moves it in the list.
    router.beforeEach((to) => {
      asked.push('auth')
      return !to.path.endsWith('private')
    })
    expect(await router.push('/s/private')).toBe('cancelled')
    expect(asked).toEqual(['part', 'auth'])
    expect(el.querySelector('i')).toBeNull()
    expect(el.querySelector('b')?.textContent).toBe('open')
    end()
    el.remove()
    router.destroy()
  })

  test('a leave dialog that mounts its component again: every blocker is asked, and the last one decides', async () => {
    const version = signal(0)
    const asked: string[] = []
    let unsaved = false
    const Form = () => {
      useBlocker(async () => {
        if (asked.push('dialog') > 50) throw new Error('goes on for ever')
        await Promise.resolve()
        version.update((n) => n + 1)

        return false
      })
      useBlocker(() => {
        asked.push('unsaved')
        return unsaved
      })

      return h('i', null, `form ${version.peek()}`)
    }
    const Home = () => h('main', null, () => (version(), h(Form, null)))
    const router = createRouter({
      mode: 'memory',
      url: '/',
      routes: [
        { path: '/', component: Home },
        { path: '/a', component: () => h('b', null, 'a') },
      ],
    })
    await router.isReady()
    const el = document.createElement('div')
    document.body.append(el)
    const end = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    for (const [blocks, result] of [[true, 'cancelled'], [false, 'committed']] as const) {
      unsaved = blocks
      asked.length = 0
      expect(await router.push('/a')).toBe(result)
      expect(asked).toEqual(['dialog', 'dialog', 'unsaved'])
      expect(el.querySelector('i')?.textContent).toBe(blocks ? 'form 2' : undefined)
    }
    end()
    el.remove()
    router.destroy()
  })
}
