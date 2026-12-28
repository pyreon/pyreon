/**
 * On a server, a version of the renderer without the check stops at the first
 * name it sets, so the request functions stay those of the copy that runs.
 */
const host = globalThis as unknown as Record<string | symbol, unknown>
const IMPL = Symbol.for('pyreon.request.scopeImpl')

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'production')
  await import('../index')
})

afterAll(() => vi.unstubAllEnvs())

it.each([
  ['0.57 to 0.59', '__PYREON_REQUEST_GROUP__', /A second copy of @pyreon\/runtime-server/],
  ['0.56', '__PYREON_REQUEST_REGISTRY__', /read only/],
  ['0.55 and older', '__PYREON_STYLER_REQUEST_STATE__', /read only/],
  ['the handler scope', IMPL, /A second copy of @pyreon\/runtime-server/],
])('%s: %s', (_version, name, error) => {
  const own = host[name]
  expect(own).toBeDefined()
  expect(() => {
    host[name] = () => undefined
  }).toThrow(error)
  expect(host[name]).toBe(own)
})
