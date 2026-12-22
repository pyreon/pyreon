// The client half of `documentLocale()`: the page's `<html lang>`. Core runs in
// Node, so the document is stubbed BEFORE the first import — vitest isolates
// each file, so `isClient` is evaluated against the stub.
const html = { lang: '' }
;(globalThis as Record<string, unknown>).document = { documentElement: html }

const { documentLocale } = await import('../locale')

describe('documentLocale, client side', () => {
  test('absent lang: undefined, so a reader keeps its own default', () => {
    html.lang = ''
    expect(documentLocale()).toBeUndefined()
  })

  test('a valid lang is returned canonicalised', () => {
    html.lang = 'de-at'
    expect(documentLocale()).toBe('de-AT')
  })

  test('a later change is seen (no stale memo)', () => {
    html.lang = 'cs'
    expect(documentLocale()).toBe('cs')
    html.lang = 'ar'
    expect(documentLocale()).toBe('ar')
  })

  test('a malformed lang is not a locale: undefined, never an exception', () => {
    html.lang = 'en_US'
    expect(documentLocale()).toBeUndefined()
    html.lang = '../../etc'
    expect(documentLocale()).toBeUndefined()
  })
})
