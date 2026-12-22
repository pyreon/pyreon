// `<html lang>` is the default locale of a reader with no provided source: canonicalised, re-read when it changes, and
// ignored (never thrown) when malformed.
import { documentLocale } from '../locale'

afterEach(() => {
  document.documentElement.lang = ''
})

describe('documentLocale', () => {
  test('absent lang: undefined, so a reader keeps its own default', () => {
    document.documentElement.lang = ''
    expect(documentLocale()).toBeUndefined()
  })

  test('a valid lang is returned canonicalised', () => {
    document.documentElement.lang = 'de-at'
    expect(documentLocale()).toBe('de-AT')
  })

  test('a later change is seen (no stale memo)', () => {
    document.documentElement.lang = 'cs'
    expect(documentLocale()).toBe('cs')
    document.documentElement.lang = 'ar'
    expect(documentLocale()).toBe('ar')
  })

  test('a malformed lang is not a locale: undefined, never an exception', () => {
    document.documentElement.lang = 'en_US'
    expect(documentLocale()).toBeUndefined()
    document.documentElement.lang = '../../etc'
    expect(documentLocale()).toBeUndefined()
  })
})
