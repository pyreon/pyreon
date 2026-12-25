/** `resetScope('user')` and a table outside `<UserScope>`: while its options throw it keeps the old rows, so the reset fails. */
import { effectScope, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stockFeatures, useTable } from '../index'

const undo: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  vi.restoreAllMocks()
})

it('the rows of a user who is gone', async () => {
  const user = signal<{ orders: { id: string }[] } | null>({ orders: [{ id: 'one of ada' }] })
  const scope = effectScope()
  undo.push(() => scope.dispose())
  const table = scope.runInScope(() =>
    useTable(() => ({ features: stockFeatures, columns: [{ accessorKey: 'id' as const }], data: user()!.orders })),
  )
  const rows = (): string[] => table.getRowModel().rows.map((row) => row.original.id)
  expect(rows()).toEqual(['one of ada'])
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(rows()).toEqual(['one of ada']) // That is why.
})
