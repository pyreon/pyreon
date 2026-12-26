import { resetScope } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { locale, now, setClock, setLocale } from '../index'
import '../testing'

it("resetScope('test') puts the clock and the locale back, resetScope('user') leaves them", async () => {
  const before = locale()
  setClock(() => 0)
  setLocale('cs-CZ')

  await resetScope('user')
  expect([now(), locale()]).toEqual([0, 'cs-CZ'])
  await resetScope('test')
  expect(now()).toBeGreaterThan(0)
  expect(locale()).toBe(before)
})
