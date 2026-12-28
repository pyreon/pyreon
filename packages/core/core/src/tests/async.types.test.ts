// What `children` of `<Async>` gets: one accessor per source, never null or
// undefined. These are TYPE assertions: the file failing to typecheck IS the
// failure. Core's vitest config has no JSX transform, so the props are checked
// through a direct `Async({...})` call, which is the check JSX performs.

import { describe, expect, expectTypeOf, it } from 'vitest'
import { Async, type AsyncLike } from '../async'

interface User {
  name: string
}

const source = <T>(data: T): AsyncLike<T> => ({
  pending: () => false,
  error: () => undefined,
  data: () => data,
})

const users = source<User[]>([{ name: 'Ada' }])
const count = source<number>(1)
const profile = source<User | null>({ name: 'Ada' })

describe('Async types', () => {
  it('one source: one accessor of its data', () => {
    Async({
      of: users,
      children: (rows) => {
        expectTypeOf(rows).toEqualTypeOf<() => User[]>()

        return rows().length
      },
    })
    expect(true).toBe(true)
  })

  it('null and undefined are not in the type: `empty` covers them', () => {
    Async({
      of: profile,
      children: (user) => {
        expectTypeOf(user()).toEqualTypeOf<User>()

        return user().name
      },
    })
    expect(true).toBe(true)
  })

  it('several sources: one accessor each, in order', () => {
    Async({
      of: [users, count],
      children: (rows, total) => {
        expectTypeOf(rows).toEqualTypeOf<() => User[]>()
        expectTypeOf(total).toEqualTypeOf<() => number>()

        return rows().length + total()
      },
    })
    expect(true).toBe(true)
  })

  it('a source without types: the content takes one accessor of anything', () => {
    // What a call into plain JavaScript returns.
    const untyped = JSON.parse('null')
    const typeOnly = () => {
      Async({ of: untyped, children: (rows) => rows().length })
      Async({ of: [untyped, users], children: (all, rows) => all().total + rows().length })
      Async({ of: source(untyped), children: (row) => row().name })
    }
    expect(typeOnly).toBeTypeOf('function')
  })

  it('one of two sources: an accessor of either data', () => {
    const typeOnly = (either: AsyncLike<User[]> | AsyncLike<number>) =>
      Async({
        of: either,
        children: (data) => {
          expectTypeOf(data()).toEqualTypeOf<User[] | number>()

          return null
        },
      })
    expect(typeOnly).toBeTypeOf('function')
  })

  it('one source or an array of two: the second accessor may be missing', () => {
    const typeOnly = (withList: boolean) => {
      const of = withList ? ([profile, users] as const) : profile
      Async({
        of,
        children: (user, rows?) => {
          expectTypeOf(user).toEqualTypeOf<() => User>()
          expectTypeOf(rows).toEqualTypeOf<(() => User[]) | undefined>()

          return user().name
        },
      })
      // @ts-expect-error with one source there is no `rows`
      Async({ of, children: (user, rows) => user().name + rows().length })
    }
    expect(typeOnly).toBeTypeOf('function')
  })

  it('a content that needs no data takes no argument', () => {
    Async({ of: users, children: () => 'loaded' })
    expect(true).toBe(true)
  })

  it('refuses the data instead of its source, and reading the accessor as the data', () => {
    const typeOnly = () => {
      // @ts-expect-error the data is not a source
      Async({ of: users.data(), children: () => 'x' })
      // @ts-expect-error `rows` is an accessor, not the list
      Async({ of: users, children: (rows) => rows.map((row) => row.name) })
    }
    expect(typeOnly).toBeTypeOf('function')
  })
})
