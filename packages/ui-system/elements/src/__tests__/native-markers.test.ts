import { isNativeCompat } from '@pyreon/core/compat'
import { describe, expect, it } from 'vitest'
import { Element, Iterator, List, Overlay, OverlayProvider, Portal, Text, Util } from '..'

describe('native-compat markers — @pyreon/elements', () => {
  // What puts its content into a place of its own is set up once.
  it.each(Object.entries({ Element, Overlay, OverlayProvider, Portal, Text }))('%s is marked native', (_name, component) => {
    expect(isNativeCompat(component)).toBe(true)
  })

  // These hand on what they get, so the layer runs them again with the next children.
  it.each(Object.entries({ Iterator, List, Util }))('%s is not', (_name, component) => {
    expect(isNativeCompat(component)).toBe(false)
  })
})
