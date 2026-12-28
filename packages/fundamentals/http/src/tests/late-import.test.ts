// @vitest-environment node
import { afterAll, expect, it, vi } from 'vitest'

afterAll(() => vi.unstubAllEnvs())

/** A second server that does not load may have loaded its own copy of this module before. */
it('imported for the first time after a second server was refused, a listener runs with its own request', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const { signal } = await import('@pyreon/reactivity')
  const { runWithRequestContext } = await import('@pyreon/runtime-server')

  vi.resetModules()
  const refused = await import('../server')
  await expect(import('@pyreon/runtime-server')).rejects.toThrow('A second copy of @pyreon/runtime-server')

  vi.resetModules()
  const { runWithRequest } = await import('../server')
  const { getAmbientRequest } = await import('../request-context')
  expect(runWithRequest).not.toBe(refused.runWithRequest)

  const version = signal(0)
  const seen: (string | undefined)[] = []
  const visit = (name: string, fn: () => void | Promise<void>): Promise<void> => {
    const request = new Request(`http://localhost/${name}`)

    return runWithRequestContext(async () => runWithRequest(request, fn), { request })
  }
  await visit('one', async () => {
    version.subscribe(() => seen.push(getAmbientRequest()?.url))
    await visit('two', () => version.set(1))
  })
  expect(seen).toEqual(['http://localhost/one'])
})
