/**
 * Locks @pyreon/validation's own Standard Schema v1 interfaces against the
 * upstream `@standard-schema/spec` package (a devDependency for this test only).
 *
 * The spec's interoperability is structural: a schema library types its
 * `~standard` property against the spec, and a consumer accepts it through its
 * own copy of the interfaces. So every type here must be EQUAL to the upstream
 * one, not merely assignable in one direction: a narrower copy would reject a
 * valid third-party schema, and a wider one would accept an invalid one.
 */
import type {
  StandardSchemaV1 as UpstreamSchema,
  StandardTypedV1 as UpstreamTyped,
} from '@standard-schema/spec'
import { type } from 'arktype'
import * as v from 'valibot'
import { describe, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import type { StandardSchemaV1, StandardTypedV1 } from '../standard-schema'

interface User {
  name: string
  age: number
}

describe('Standard Schema v1: ours equals upstream', () => {
  it('StandardTypedV1 and its members', () => {
    expectTypeOf<StandardTypedV1>().toEqualTypeOf<UpstreamTyped>()
    expectTypeOf<StandardTypedV1<string, User>>().toEqualTypeOf<UpstreamTyped<string, User>>()
    expectTypeOf<StandardTypedV1.Props<string, User>>().toEqualTypeOf<UpstreamTyped.Props<string, User>>()
    expectTypeOf<StandardTypedV1.Types<string, User>>().toEqualTypeOf<UpstreamTyped.Types<string, User>>()
    expectTypeOf<StandardTypedV1.InferInput<StandardTypedV1<string, User>>>().toEqualTypeOf<
      UpstreamTyped.InferInput<UpstreamTyped<string, User>>
    >()
    expectTypeOf<StandardTypedV1.InferOutput<StandardTypedV1<string, User>>>().toEqualTypeOf<
      UpstreamTyped.InferOutput<UpstreamTyped<string, User>>
    >()
  })

  it('StandardSchemaV1 and its members', () => {
    expectTypeOf<StandardSchemaV1>().toEqualTypeOf<UpstreamSchema>()
    expectTypeOf<StandardSchemaV1<string, User>>().toEqualTypeOf<UpstreamSchema<string, User>>()
    expectTypeOf<StandardSchemaV1.Props<string, User>>().toEqualTypeOf<UpstreamSchema.Props<string, User>>()
    expectTypeOf<StandardSchemaV1.Result<User>>().toEqualTypeOf<UpstreamSchema.Result<User>>()
    expectTypeOf<StandardSchemaV1.SuccessResult<User>>().toEqualTypeOf<UpstreamSchema.SuccessResult<User>>()
    expectTypeOf<StandardSchemaV1.FailureResult>().toEqualTypeOf<UpstreamSchema.FailureResult>()
    expectTypeOf<StandardSchemaV1.Issue>().toEqualTypeOf<UpstreamSchema.Issue>()
    expectTypeOf<StandardSchemaV1.PathSegment>().toEqualTypeOf<UpstreamSchema.PathSegment>()
    expectTypeOf<StandardSchemaV1.Options>().toEqualTypeOf<UpstreamSchema.Options>()
    expectTypeOf<StandardSchemaV1.Types<string, User>>().toEqualTypeOf<UpstreamSchema.Types<string, User>>()
    expectTypeOf<StandardSchemaV1.InferInput<StandardSchemaV1<string, User>>>().toEqualTypeOf<
      UpstreamSchema.InferInput<UpstreamSchema<string, User>>
    >()
    expectTypeOf<StandardSchemaV1.InferOutput<StandardSchemaV1<string, User>>>().toEqualTypeOf<
      UpstreamSchema.InferOutput<UpstreamSchema<string, User>>
    >()
  })

  it('is mutually assignable with upstream', () => {
    expectTypeOf<StandardSchemaV1<string, User>>().toExtend<UpstreamSchema<string, User>>()
    expectTypeOf<UpstreamSchema<string, User>>().toExtend<StandardSchemaV1<string, User>>()
    expectTypeOf<StandardTypedV1<string, User>>().toExtend<UpstreamTyped<string, User>>()
    expectTypeOf<UpstreamTyped<string, User>>().toExtend<StandardTypedV1<string, User>>()
  })

  it('third-party schemas satisfy ours with the same inferred output', () => {
    const zs = z.object({ name: z.string(), age: z.number() })
    const vs = v.object({ name: v.string(), age: v.number() })
    const as = type({ name: 'string', age: 'number' })
    expectTypeOf(zs).toExtend<StandardSchemaV1>()
    expectTypeOf(vs).toExtend<StandardSchemaV1>()
    expectTypeOf(as).toExtend<StandardSchemaV1>()
    expectTypeOf<StandardSchemaV1.InferOutput<typeof zs>>().toEqualTypeOf<UpstreamSchema.InferOutput<typeof zs>>()
    expectTypeOf<StandardSchemaV1.InferOutput<typeof vs>>().toEqualTypeOf<UpstreamSchema.InferOutput<typeof vs>>()
    expectTypeOf<StandardSchemaV1.InferOutput<typeof as>>().toEqualTypeOf<UpstreamSchema.InferOutput<typeof as>>()
  })
})
