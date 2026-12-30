/** Compile-time tests: a record as an `interface`, the search term, `params`, and the options of a column. */
import { signal } from '@pyreon/reactivity'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Feature, FeatureTableOptions, ListOptions } from '../types'
import { defineFeature } from '../define-feature'

/** An interface: it has no index signature, so `Record<string, unknown>` refuses it. */
interface User {
  id: string
  name: string
  age: number
}

const users = defineFeature<User>({ name: 'users', schema: { id: 'string', name: 'string', age: 'number' }, api: '/api/users' })

describe('defineFeature', () => {
  it('takes a record that is an interface', () => {
    expectTypeOf(users).toEqualTypeOf<Feature<User>>()
    expectTypeOf<ReturnType<ReturnType<typeof users.useList>['data']>>().toEqualTypeOf<User[] | undefined>()
    expect(users.fields.map((field) => field.name)).toEqual(['id', 'name', 'age'])
    // @ts-expect-error a string is no record
    void (() => defineFeature<string>({ name: 'x', schema: {}, api: '/x' }))
  })
})

describe('useSearch and useList', () => {
  it('take a function for the term, the params and the page', () => {
    const term = signal('')

    expectTypeOf(term).toExtend<Parameters<typeof users.useSearch>[0]>()
    expectTypeOf(() => term().trim()).toExtend<Parameters<typeof users.useSearch>[0]>()
    expectTypeOf<() => { role: string }>().toExtend<ListOptions['params']>()
    expectTypeOf<{ role: string }>().toExtend<ListOptions['params']>()
    expectTypeOf<() => number>().toExtend<ListOptions['page']>()
    expectTypeOf<string>().not.toExtend<Parameters<typeof users.useSearch>[0]>()
    expectTypeOf<() => number>().not.toExtend<Parameters<typeof users.useSearch>[0]>()
    expectTypeOf<() => { role: string[] }>().not.toExtend<ListOptions['params']>()
  })
})

describe('columnOverrides', () => {
  it('knows the value and the row of a cell', () => {
    const options: FeatureTableOptions<User> = {
      columnOverrides: {
        age: {
          header: 'Age',
          enableSorting: false,
          cell: (info) => {
            expectTypeOf(info.getValue()).toEqualTypeOf<number>()
            expectTypeOf(info.row.original).toEqualTypeOf<User>()

            return info.getValue().toFixed(0)
          },
        },
        name: { sortFn: 'text', filterFn: 'includesString', cell: 'x' },
      },
    }

    expect(Object.keys(options.columnOverrides ?? {})).toEqual(['age', 'name'])
  })

  it('refuses a field that the record has not, and a cell that shows nothing', () => {
    // @ts-expect-error no field `email`
    void ({ columnOverrides: { email: { header: 'E-mail' } } } satisfies FeatureTableOptions<User>)
    // @ts-expect-error a cell is a text or a function
    void ({ columnOverrides: { name: { cell: 5 } } } satisfies FeatureTableOptions<User>)
  })
})
