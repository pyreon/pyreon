import { isNativeCompat } from '@pyreon/core/compat'
import { describe, expect, it } from 'vitest'
import { RouterProvider, RouterView } from '../components'
import { Link } from '../link'

// Marker-presence assertion (PR 3 lock-in). Bisect-verified: removing
// any of the `nativeCompat(...)` calls in components.tsx fails the
// corresponding test.
describe('native-compat markers — @pyreon/router', () => {
  it('RouterProvider is marked native', () => {
    expect(isNativeCompat(RouterProvider)).toBe(true)
  })
  it('RouterView is marked native', () => {
    expect(isNativeCompat(RouterView)).toBe(true)
  })
  it('Link is marked native', () => {
    expect(isNativeCompat(Link)).toBe(true)
  })
})
