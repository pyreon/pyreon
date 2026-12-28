// @vitest-environment node
import { computed } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, expect, it } from 'vitest'
import { setCookieSource, useCookie } from '../cookie'
import { setRegistryProvider } from '../registry'

const theme = computed(() => useCookie('theme', 'none')())
const request = (value: string) => new Request('http://x/', { headers: { cookie: `theme=%22${value}%22` } })

afterEach(() => {
  setCookieSource(null)
  setRegistryProvider(() => undefined)
})

it('a module-level computed over a cookie has one value per request', async () => {
  for (const value of ['dark', 'light']) {
    expect(await runWithRequestContext(async () => theme(), { request: request(value) })).toBe(value)
  }
})

it('and follows a cookie source and a registry the application sets', () => {
  for (const value of ['dark', 'light']) {
    const map = new Map<string, unknown>()
    setRegistryProvider(() => map)
    setCookieSource(() => `theme=%22${value}%22`)
    expect(theme()).toBe(value)
  }
})
