// @vitest-environment node
/** On a server `resetScope()` ends the http requests of its own request, never those of another. */
import { resetScope } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { AbortError } from '../errors'
import { refresh } from '../middleware'
import { toHttpResponse } from '../transport'

const outcome = (promise: Promise<unknown>): Promise<unknown> => promise.catch((err: unknown) => err)

describe('resetScope() with two requests at the same time', () => {
  afterEach(() => vi.unstubAllGlobals())

  it("leaves the other request's fetches alone", async () => {
    let send!: () => void
    const sent = new Promise<void>((r) => (send = r))
    const api = createHttp({
      transport: (request) =>
        new Promise((resolve, reject) => {
          request.signal!.addEventListener('abort', () => reject(request.signal!.reason))
          void sent.then(() => resolve(toHttpResponse(new Response('hello'), request)))
        }),
    })
    const ada = runWithRequestContext(async () => {
      const got = outcome(api.get('/ada').text())
      await new Promise((r) => setTimeout(r, 5))
      await resetScope('user')
      send()

      return got
    })
    const bob = runWithRequestContext(() => outcome(api.get('/bob').text()))

    expect(await ada).toBeInstanceOf(AbortError)
    expect(await bob).toBe('hello')
  })

  it.each([true, false])('refresh() of a shared client is shared within one request only (users: %s)', async (users) => {
    vi.stubGlobal('__PYREON_USERS__', users)
    let refreshes = 0
    const api = createHttp({
      transport: async (request) => toHttpResponse(new Response('', { status: refreshes < 2 ? 401 : 200 }), request),
      use: [
        refresh({
          refresh: async () => {
            refreshes++
            await new Promise((r) => setTimeout(r, 5))
          },
        }),
      ],
    })
    const visit = (): Promise<number[]> =>
      runWithRequestContext(async () => (await Promise.all([api.get('/a'), api.get('/b')])).map((r) => r.status))

    expect(await Promise.all([visit(), visit()])).toEqual([[200, 200], [200, 200]])
    expect(refreshes).toBe(2)
  })
})
