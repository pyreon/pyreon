/**
 * `deepPatch` merges plain objects key by key. JSX is one value, so it is
 * replaced as a whole: data written over it stays data, and JSX written over
 * data stays JSX.
 */
import { h } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { defineSchemaStore } from '@pyreon/store'
import { zodSchema } from '@pyreon/validation/zod'
import { expect, it } from 'vitest'
import { z } from 'zod'

it('deepPatch replaces JSX as one value', () => {
  const icon = h('b', { id: 'a' }, 'x')
  const useS = defineSchemaStore('deep-patch-jsx', {
    schema: zodSchema(z.object({ icon: z.any(), n: z.number() })),
    initial: { icon, n: 1 },
  })
  const s = useS()
  const body = JSON.parse('{"icon":{"type":"i","props":{"id":"data"},"children":["y"],"key":null}}')
  s.deepPatch(body)
  expect(_isVNode(s.state.icon)).toBe(false)
  expect(s.state).toEqual({ ...body, n: 1 })
  s.deepPatch({ icon })
  expect(s.state.icon).toEqual(icon)
})

it('deepPatch merges data that has a `$$pyreon` key', () => {
  const useS = defineSchemaStore('deep-patch-mark-key', {
    schema: zodSchema(z.object({ user: z.any() })),
    initial: { user: { name: 'a', age: 1 } },
  })
  const s = useS()
  s.deepPatch(JSON.parse('{"user":{"name":"b","$$pyreon":1}}'))
  expect(s.state.user).toEqual({ name: 'b', age: 1, $$pyreon: 1 })
})
