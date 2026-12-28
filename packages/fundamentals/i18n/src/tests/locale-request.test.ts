// @vitest-environment node
/**
 * A module-level instance on a server: one instance serves every request of the process, so its locale must be per
 * request. `i18n.locale.set()` inside a request changes that request only; outside one (startup) it sets the default
 * every request starts from. NODE environment: the request registry is the one `@pyreon/runtime-server` publishes.
 */
import { runWithRequestContext } from '@pyreon/runtime-server'
import { createI18n } from '../index'

const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Module level, as an app's `src/lib/i18n.ts`.
const i18n = createI18n({
  locale: 'en',
  messages: { en: { hello: 'Hello' }, de: { hello: 'Hallo' }, cs: { hello: 'Ahoj' } },
})

describe('a module-level instance is per request on a server', () => {
  it('concurrent requests in different locales never see each other', async () => {
    const request = (tag: string, delay: number) =>
      runWithRequestContext(async () => {
        i18n.locale.set(tag)
        const first = i18n.t('hello')
        await tick(delay)
        const second = i18n.t('hello')
        await tick(delay)

        return [first, second, i18n.t('hello'), i18n.locale()]
      })
    const [de, cs, plain] = await Promise.all([
      request('de', 6),
      request('cs', 2),
      runWithRequestContext(async () => {
        await tick(4)
        return [i18n.t('hello'), i18n.locale()]
      }),
    ])
    expect(de).toEqual(['Hallo', 'Hallo', 'Hallo', 'de'])
    expect(cs).toEqual(['Ahoj', 'Ahoj', 'Ahoj', 'cs'])
    expect(plain, 'a request that sets nothing gets the default, not a neighbour').toEqual(['Hello', 'en'])
  })

  it('outside a request a set is the startup default for later requests', async () => {
    i18n.locale.set('de')
    expect(await runWithRequestContext(async () => i18n.t('hello'))).toBe('Hallo')
    i18n.locale.set('en')
  })
})
