/**
 * Parallel to `@pyreon/store`'s deep-patch-jsx test: `deepPatch` replaces JSX
 * as one value and never merges data into it.
 */
import { zodSchema } from '@pyreon/validation/zod'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { model } from '../model'
import { getSnapshot } from '../snapshot'

it('deepPatch replaces JSX as one value', () => {
  // What `h()` writes; this package does not depend on `@pyreon/core`.
  const icon = { type: 'b', props: { id: 'a' }, children: ['x'], key: null, $$pyreon: Symbol.for('pyreon.vnode') }
  const M = model({ schema: zodSchema(z.object({ icon: z.any(), n: z.number() })), initial: { icon, n: 1 } })
  const m = M.create() as ReturnType<typeof M.create> & { deepPatch: (p: unknown) => void }
  const body = JSON.parse('{"icon":{"type":"i","props":{"id":"data"},"children":["y"],"key":null}}')
  m.deepPatch(body)
  expect(getSnapshot(m)).toEqual({ ...body, n: 1 })
  m.deepPatch({ icon })
  expect(getSnapshot(m)).toEqual({ icon, n: 1 })
})
