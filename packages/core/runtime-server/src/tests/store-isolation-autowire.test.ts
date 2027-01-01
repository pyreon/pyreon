import { h } from '@pyreon/core'
import { describe, expect, test, vi } from 'vitest'
import * as server from '../index'

const { renderToString, runWithRequestContext } = server

/**
 * Per-request registries for packages keyed by a user-chosen id
 * (`@pyreon/store`, `@pyreon/storage`, `@pyreon/state-tree`). This module
 * publishes ONE resolver, `__PYREON_REQUEST_REGISTRY__(name)`, and each package
 * asks it on every registry access. Neither package imports the other, so
 * these specs drive the resolver directly; the consuming half is locked in each
 * package (`store/src/tests/registry-seam.ssr.test.ts`).
 *
 * Before, each package published a setter that this module wired only when a
 * request OPENED. A request already in flight when the package first loaded (a
 * lazy route chunk importing `@pyreon/store` mid-request) used the process
 * default map, shared with every other request in that window (#5012 review
 * F12).
 */
type Host = { __PYREON_REQUEST_REGISTRY__?: (name: string) => Map<string, unknown> | undefined }

const resolve = (name: string): Map<string, unknown> | undefined =>
  (globalThis as Host).__PYREON_REQUEST_REGISTRY__?.(name)

describe('per-request registry resolver', () => {
  test('is published when the renderer loads', () => {
    expect(typeof (globalThis as Host).__PYREON_REQUEST_REGISTRY__).toBe('function')
  })

  test('answers undefined outside a request (the package then uses its process default)', () => {
    expect(resolve('store')).toBeUndefined()
  })

  test('each request gets its own map, the same one on every access, one per name', async () => {
    const a = await runWithRequestContext(async () => {
      const first = resolve('store')
      expect(resolve('store')).toBe(first)
      expect(resolve('storage')).not.toBe(first)

      return first
    })
    const b = await runWithRequestContext(async () => resolve('store'))
    expect(a).toBeInstanceOf(Map)
    expect(a).not.toBe(b)
  })

  test('two renders never share a map, and no call is needed for it', async () => {
    const maps: unknown[] = []
    const Page = () => {
      maps.push(resolve('store'))

      return h('div', null, 'page')
    }
    await renderToString(h(Page, null))
    await renderToString(h(Page, null))
    expect(maps).toEqual([expect.any(Map), expect.any(Map)])
    expect(maps[0]).not.toBe(maps[1])
    expect(Object.keys(server)).not.toContain('configureStoreIsolation')
  })

  test('a value written in one request is invisible to the next', async () => {
    await runWithRequestContext(async () => {
      resolve('store')!.set('user', 'alice')
    })
    expect(await runWithRequestContext(async () => resolve('store')!.get('user'))).toBeUndefined()
  })

  test('a request opened BEFORE the registry was first asked for still gets its own map (F12)', async () => {
    let releaseA!: () => void
    const gateA = new Promise<void>((r) => (releaseA = r))
    let bOpened!: () => void
    const opened = new Promise<void>((r) => (bOpened = r))
    const a = runWithRequestContext(async () => {
      await opened
      resolve('late-pkg')!.set('who', 'alice')
      releaseA()

      return resolve('late-pkg')!.get('who')
    })
    const b = runWithRequestContext(async () => {
      bOpened()
      await gateA
      return resolve('late-pkg')!.get('who')
    })
    expect(await Promise.all([a, b])).toEqual(['alice', undefined])
  })

  test('a nested request shadows the outer one', async () => {
    await runWithRequestContext(async () => {
      resolve('store')!.set('who', 'outer')
      await runWithRequestContext(async () => {
        expect(resolve('store')!.get('who')).toBeUndefined()
      })
      expect(resolve('store')!.get('who')).toBe('outer')
    })
  })

  test('the store registry is handed to its disposer, inside the request, when the request ends', async () => {
    const seen: [Map<string, unknown>, Map<string, unknown> | undefined][] = []
    const g = globalThis as { __PYREON_STORE_DISPOSE_REGISTRY__?: ((m: Map<string, unknown>) => void) | undefined }
    const prev = g.__PYREON_STORE_DISPOSE_REGISTRY__
    g.__PYREON_STORE_DISPOSE_REGISTRY__ = (m) => seen.push([m, resolve('store')])
    try {
      const map = await runWithRequestContext(async () => resolve('store'))
      expect(seen).toEqual([[map, map]])
      // A registry nobody asked for is not created just to be disposed.
      await runWithRequestContext(async () => undefined)
      expect(seen).toHaveLength(1)
    } finally {
      g.__PYREON_STORE_DISPOSE_REGISTRY__ = prev
    }
  })

  test('a throwing disposer is reported, never fails the render', async () => {
    const g = globalThis as { __PYREON_STORE_DISPOSE_REGISTRY__?: ((m: Map<string, unknown>) => void) | undefined }
    const prev = g.__PYREON_STORE_DISPOSE_REGISTRY__
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    g.__PYREON_STORE_DISPOSE_REGISTRY__ = () => {
      throw new Error('boom')
    }
    try {
      await expect(runWithRequestContext(async () => resolve('store') && 'ok')).resolves.toBe('ok')
      expect(err).toHaveBeenCalledWith(expect.stringContaining('__PYREON_STORE_DISPOSE_REGISTRY__'), expect.any(Error))
    } finally {
      g.__PYREON_STORE_DISPOSE_REGISTRY__ = prev
      err.mockRestore()
    }
  })

  test('rendering works when no package ever asks for a registry', async () => {
    await expect(renderToString(h('div', null, 'no-store'))).resolves.toBe('<div>no-store</div>')
  })
})
