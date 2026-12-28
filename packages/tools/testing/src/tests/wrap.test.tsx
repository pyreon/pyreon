/**
 * `render(ui, { wrap })`, and what the `@pyreon/testing/vitest` setup file does
 * after each test (`resetScope('test')`; vitest.config.ts wires it as an app
 * would).
 */
import { useQuery } from '@pyreon/query'
import { registerReset, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { toast } from '@pyreon/toast'
import { describe, expect, it } from 'vitest'
import { withI18n } from '../i18n'
import { render, renderHook, type Wrapper } from '../index'
import { withQueryClient } from '../query'
import { withRouter } from '../router'
import { getToasts } from '../toast'
import { withTheme } from '../ui'

const box =
  (name: string): Wrapper =>
  (children) => <div class={name}>{children}</div>

describe('wrap', () => {
  it('the first one is outermost', () => {
    const { container } = render(<b>ui</b>, { wrap: [box('a'), box('b')] })
    expect(container.innerHTML).toBe('<div class="a"><div class="b"><b>ui</b></div></div>')
  })

  it('takes what an app needs in one list', async () => {
    const app = await withRouter({ routes: [{ path: '/', component: () => <p>Home</p> }] })
    const query = withQueryClient()
    const i18n = withI18n({ locale: 'en', messages: { en: {} } })
    const { container } = render(null, { wrap: [withTheme(), i18n, query, box('shell'), app] })
    expect(container.querySelector('.shell')!.textContent).toBe('Home')
  })

  it('goes around a hook', async () => {
    const { result } = renderHook(() => useQuery(() => ({ queryKey: ['n'], queryFn: () => Promise.resolve(1) })), {
      wrap: [withQueryClient()],
    })
    await expect.poll(() => result.current.data()).toBe(1)
  })
})

describe('between two tests', () => {
  const useCounter = defineStore('wrap-counter', () => ({ count: signal(0) }))
  let own = 0
  registerReset(() => {
    own = 0
  })

  it.each(['first', 'second'])('the %s starts with nothing', () => {
    expect([useCounter().store.count(), own, getToasts().length]).toEqual([0, 0, 0])
    useCounter().store.count.set(own = 5)
    toast('left behind')
  })
})
