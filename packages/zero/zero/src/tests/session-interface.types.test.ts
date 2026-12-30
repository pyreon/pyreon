/** Compile-time tests: the values of a session can be an `interface`. */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { getSession, requireUser } from '../session'

interface Visitor {
  userId: string
  visits: number
}

describe('the values of a session as an interface', () => {
  it('are taken by getSession and requireUser', () => {
    const read = (request: Request) => getSession<Visitor>(request)
    type Read = ReturnType<typeof read>

    expectTypeOf<ReturnType<Read['all']>>().toEqualTypeOf<Partial<Visitor>>()
    expectTypeOf<Parameters<Read['get']>[0]>().toEqualTypeOf<'userId' | 'visits'>()
    expect(typeof requireUser<Visitor>({ check: (session) => session.get('visits') !== undefined })).toBe('function')
    // @ts-expect-error the session has no `role`
    void ((session: Read) => session.get('role'))
    // @ts-expect-error a text has no values
    void ((request: Request) => getSession<string>(request))
  })
})
