/**
 * @vitest-environment happy-dom
 *
 * `startClientLazy` hands the app's router options to `startClient` once the
 * app loads. It forwarded `layout` and the islands options only, so an app on
 * the lazy entry could not set `trailingSlash` or a navigation `onError`
 * (zero's default production report then had no override).
 */
import { describe, expect, it, vi } from 'vitest'

const startClient = vi.fn((_opts: Record<string, unknown>) => () => {})
vi.mock('../client', () => ({ startClient }))

describe('startClientLazy forwards the router options', () => {
  it('passes trailingSlash and onError to startClient', async () => {
    const { startClientLazy } = await import('../client-lazy')
    const onError = () => undefined
    const stop = startClientLazy({ routes: async () => ({ routes: [] }), trailingSlash: 'add', onError })
    await vi.waitFor(() => expect(startClient).toHaveBeenCalledTimes(1))
    expect(startClient.mock.calls[0]![0]).toMatchObject({ routes: [], trailingSlash: 'add', onError })
    stop()
  })
})
