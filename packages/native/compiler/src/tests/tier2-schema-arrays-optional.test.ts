// Gap 4 v2.2 — compound array element types (z.array(z.X())) and
// optional/nullable fields (.optional(), .nullable()). Tests verify
// emitted Swift/Kotlin types and parse() behavior for these shapes.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

describe('Gap 4 v2.2 — schema arrays + optional/nullable', () => {
  // ───────────────────────────────── Swift ─────────────────────────────────

  it('Swift: z.array(z.string()) emits [String]', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  tags: z.array(z.string()),
}))
`
    const r = transform(src, { target: 'swift' })
    expect(r.code).toContain('var tags: [String]')
    // parse() casts the input to [String] with the same failed-read throw
    expect(r.code).toContain('input["tags"] as? [String]')
    expect(r.code).toContain('failedRead(input, "tags"')
  })

  it('Swift: z.array(z.number()) emits [Int]', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  scores: z.array(z.number()),
}))
`
    const r = transform(src, { target: 'swift' })
    expect(r.code).toContain('var scores: [Int]')
    expect(r.code).toContain('input["scores"] as? [Int]')
  })

  it('Swift: z.array(z.boolean()) emits [Bool]', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  flags: z.array(z.boolean()),
}))
`
    const r = transform(src, { target: 'swift' })
    expect(r.code).toContain('var flags: [Bool]')
    expect(r.code).toContain('input["flags"] as? [Bool]')
  })

  it('Swift: .optional() field emits optional Swift type with nil default', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  nickname: z.string().optional(),
}))
`
    const r = transform(src, { target: 'swift' })
    // Field declaration: optional type with nil default
    expect(r.code).toContain('var nickname: String? = nil')
    // parse() uses present-checked branch (not the required-or-throw shape)
    expect(r.code).toContain('if let raw = pyreonSchemaPresent(input, "nickname"')
  })

  it('Swift: .nullable() field is treated as optional', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  bio: z.string().nullable(),
}))
`
    const r = transform(src, { target: 'swift' })
    expect(r.code).toContain('var bio: String? = nil')
    expect(r.code).toContain('if let raw = pyreonSchemaPresent(input, "bio"')
  })

  it('Swift: mixed optional + required fields generate both shapes', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  email: z.string(),
  nickname: z.string().optional(),
}))
`
    const r = transform(src, { target: 'swift' })
    // Required field: non-optional + required-or-throw shape
    expect(r.code).toContain('var email: String = ""')
    expect(r.code).toContain(
      'guard let emailVal = input["email"] as? String else',
    )
    // Optional field: nullable + present-checked shape
    expect(r.code).toContain('var nickname: String? = nil')
    expect(r.code).toContain('if let raw = pyreonSchemaPresent(input, "nickname"')
  })

  // ───────────────────────────────── Kotlin ────────────────────────────────

  it('Kotlin: z.array(z.string()) emits List<String>', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  tags: z.array(z.string()),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var tags: List<String>')
    // Element by element: `as? List<String>` is unchecked (kotlinc warns) and accepted `["a", 1]`.
    expect(r.code).toContain('((input["tags"] as? List<*>)?.let list@{ l -> l.map { el -> (el as? String) ?: return@list null } })')
  })

  it('Kotlin: z.array(z.number()) emits List<Int>', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  scores: z.array(z.number()),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var scores: List<Long>')
    expect(r.code).toContain('((input["scores"] as? List<*>)?.let list@{ l -> l.map { el -> ((el as? Number)?.let')
  })

  it('Kotlin: z.array(z.boolean()) emits List<Boolean>', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  flags: z.array(z.boolean()),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var flags: List<Boolean>')
    expect(r.code).toContain('((input["flags"] as? List<*>)?.let list@{ l -> l.map { el -> (el as? Boolean) ?: return@list null } })')
  })

  it('Kotlin: .optional() field emits nullable type with null default', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  nickname: z.string().optional(),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var nickname: String? = null')
    // parse() uses the has-value-gated branch (not the unconditional cast-or-throw)
    expect(r.code).toContain('pyreonSchemaHasValue(input, "nickname"')
  })

  it('Kotlin: .nullable() field is treated as optional', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  bio: z.string().nullable(),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var bio: String? = null')
    expect(r.code).toContain('pyreonSchemaHasValue(input, "bio"')
  })

  it('Kotlin: mixed optional + required fields generate both shapes', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  email: z.string(),
  nickname: z.string().optional(),
}))
`
    const r = transform(src, { target: 'kotlin' })
    expect(r.code).toContain('var email: String = ""')
    expect(r.code).toContain('input["email"] as? String')
    expect(r.code).toContain('var nickname: String? = null')
    expect(r.code).toContain('pyreonSchemaHasValue(input, "nickname"')
  })

  // ───────────────────────────── Cross-target ─────────────────────────────

  it('both targets: array field bypasses string/number constraint checks', () => {
    // Constraint emission is guarded on f.type === 'string' || 'number';
    // array types must not trigger constraint-violation throws for the
    // ARRAY itself. (Per-element constraints are a v3 enhancement.)
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const s = zodSchema(z.object({
  tags: z.array(z.string()),
}))
`
    const swift = transform(src, { target: 'swift' })
    const kotlin = transform(src, { target: 'kotlin' })
    // No constraint-violation throw on the array itself in either emit
    expect(swift.code).not.toContain('tagsVal.utf16.count < ')
    expect(swift.code).not.toContain('tagsVal.utf16.count > ')
    expect(kotlin.code).not.toContain('tagsVal.length < ')
    expect(kotlin.code).not.toContain('tagsVal.length > ')
  })

  it('both targets: combined arrays + optionals + scalars compile cleanly', () => {
    const src = `
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'

export const userSchema = zodSchema(z.object({
  id: z.string(),
  name: z.string().min(2),
  age: z.number().optional(),
  tags: z.array(z.string()),
  notes: z.array(z.string()).optional(),
}))
`
    const swift = transform(src, { target: 'swift' })
    expect(swift.code).toContain('var id: String')
    expect(swift.code).toContain('var name: String')
    expect(swift.code).toContain('var age: Double? = nil')
    expect(swift.code).toContain('var tags: [String]')
    expect(swift.code).toContain('var notes: [String]? = nil')
    // The .min(2) on name still emits its constraint
    expect(swift.code).toContain('nameVal.utf16.count < 2')

    const kotlin = transform(src, { target: 'kotlin' })
    expect(kotlin.code).toContain('var id: String')
    expect(kotlin.code).toContain('var name: String')
    expect(kotlin.code).toContain('var age: Double? = null')
    expect(kotlin.code).toContain('var tags: List<String>')
    expect(kotlin.code).toContain('var notes: List<String>? = null')
    expect(kotlin.code).toContain('nameVal.length < 2')
  })
})
