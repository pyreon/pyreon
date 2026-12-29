import { describe, expect, it } from 'vitest'
import { defineConstants } from '../define-constants'

describe('defineConstants', () => {
  it('reaches every environment, also one with a `define` of its own', () => {
    const shared = { USER: '1' }
    const resolved = { define: shared, environments: { client: { define: { ...shared, OWN: '2' } }, ssr: { define: shared }, worker: {} } }
    defineConstants(resolved, { __BASE__: '/app/', __CONFIG__: { mode: 'ssg' } })

    const constants = { __BASE__: '"/app/"', __CONFIG__: '{"mode":"ssg"}' }
    expect(resolved).toEqual({
      define: { USER: '1', ...constants },
      environments: { client: { define: { USER: '1', OWN: '2', ...constants } }, ssr: { define: { USER: '1', ...constants } }, worker: { define: constants } },
    })
  })
})
