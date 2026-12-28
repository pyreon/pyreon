/** `filter` is JSON in the address, read by a transform that throws for text that is none. */
import { s } from '@pyreon/validate'
import * as v from 'valibot'
import { z } from 'zod'

const parse = (text: string): unknown => JSON.parse(text)

export const searches = {
  zod: z.object({ filter: z.string().default('{}').transform(parse) }),
  valibot: v.object({ filter: v.pipe(v.optional(v.string(), '{}'), v.transform(parse)) }),
  validate: s.object({ filter: s.string().default('{}').transform(parse) }),
  function: (raw: Record<string, string>) => ({ filter: parse(raw.filter ?? '{}') }),
}
