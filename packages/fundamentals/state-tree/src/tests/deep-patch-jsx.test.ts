/**
 * Parallel to `@pyreon/store`'s deep-patch-jsx test: `deepPatch` replaces JSX
 * as one value and never merges data into it.
 */
import { h } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { zodSchema } from '@pyreon/validation/zod'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { model } from '../model'
import { getSnapshot } from '../snapshot'

it('deepPatch replaces JSX as one value', () => {
  const icon = h('b', { id: 'a' }, 'x')
  const M = model({ schema: zodSchema(z.object({ icon: z.any(), n: z.number() })), initial: { icon, n: 1 } })
  const m = M.create() as ReturnType<typeof M.create> & { deepPatch: (p: unknown) => void }
  const body = JSON.parse('{"icon":{"type":"i","props":{"id":"data"},"children":["y"],"key":null}}')
  m.deepPatch(body)
  expect(_isVNode((getSnapshot(m) as { icon: unknown }).icon)).toBe(false)
  expect(getSnapshot(m)).toEqual({ ...body, n: 1 })
  m.deepPatch({ icon })
  expect(getSnapshot(m)).toEqual({ icon, n: 1 })
})

it('deepPatch merges data that has a `$$pyreon` key', () => {
  const M = model({ schema: zodSchema(z.object({ user: z.any() })), initial: { user: { name: 'a', age: 1 } } })
  const m = M.create() as ReturnType<typeof M.create> & { deepPatch: (p: unknown) => void }
  m.deepPatch(JSON.parse('{"user":{"name":"b","$$pyreon":1}}'))
  expect(getSnapshot(m)).toEqual({ user: { name: 'b', age: 1, $$pyreon: 1 } })
})
