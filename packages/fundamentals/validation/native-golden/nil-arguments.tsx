// Every argument form a schema parse lowers by its form, with the nil rule each operand keeps: `??`, `||` over an
// object, a nil-branch ternary (a nil WHOLE input), spreads before and after a written key, a literal stored in a
// `const` (converted with the nils the literal wrote, not the declared ones of the struct it was emitted as), and a
// typed value that may be nil.
import { z } from 'zod'
import { zodSchema } from '@pyreon/validation'

export interface Tagged {
  id: string
  tag?: string
  note: string | null
}

export const Item = zodSchema(z.object({ id: z.string(), tag: z.string().optional(), note: z.string().nullable() }))
export const Loose = zodSchema(z.object({ tag: z.string().optional() }))

export function coalesce(m: Tagged | undefined, v: string | undefined) {
  return Item.parse(m ?? { id: 'i', tag: v, note: null })
}

export function orObject(m: Tagged | undefined) {
  return Item.parse(m || { id: 'i', tag: undefined, note: null })
}

export function nilBranch(c: boolean, n: string | null) {
  return Loose.parse(c ? { tag: n ?? undefined } : undefined)
}

export function spreads(b: Tagged, c: boolean) {
  return Item.parse({ ...b, tag: undefined, ...(c ? { note: null } : {}) })
}

export function stored(t: string, n: string | null) {
  const o = { id: t, note: n, extra: 1 }
  return Item.parse(o)
}

export function maybeTyped(p: Tagged | undefined) {
  return Item.parse(p)
}
