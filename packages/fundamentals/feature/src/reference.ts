import type { StandardSchemaV1 } from '@pyreon/validation'

/** Symbol used to tag reference schema objects. */
const REFERENCE_TAG = Symbol.for('pyreon:feature:reference')

/** The value of a reference: the id of an item. */
type Id = string | number

/** What the answers of `safeParse` look like, in every library that has it. */
type ParseAnswer = { success: true; data: Id } | { success: false; error: { issues: { message: string }[] } }

/** The state that Valibot hands from schema to schema, and back. */
interface ValibotDataset {
  typed?: boolean
  value?: unknown
  issues?: unknown
}

/**
 * What `reference()` returns: a schema for the id of an item of another feature.
 *
 * It is an element for the object schemas of Zod (3 and 4), Valibot and ArkType, and none of them is imported here, so an
 * app pays for the one it uses. Each asks its elements in a way of its own; the answer to all of them is the same.
 */
export interface ReferenceSchema {
  /** Marker symbol for detection. */
  [key: symbol]: true
  /** Name of the referenced feature. */
  readonly _featureName: string
  safeParse: (value: unknown) => ParseAnswer
  safeParseAsync: (value: unknown) => Promise<ParseAnswer>

  /** Standard Schema: ArkType takes it, and every other library that takes foreign schemas. */
  readonly '~standard': {
    readonly version: 1
    /** Valibot's types ask for its own name in this place. Nobody reads the value. */
    readonly vendor: 'valibot'
    readonly validate: (value: unknown) => StandardSchemaV1.Result<Id>
    readonly types?: { readonly input: Id; readonly output: Id } | undefined
  }

  /** Zod 4. What this package does not describe has the type `never`: nobody is to read it here. */
  readonly _zod: {
    readonly output: Id
    readonly input: Id
    readonly traits: Set<string>
    readonly run: (payload: never) => never
    readonly parse: (payload: never) => never
    readonly toJSONSchema: () => unknown
    readonly bag: Record<string, unknown>
    readonly pattern: undefined
    readonly deferred: undefined
    readonly version: never
    readonly def: never
    readonly constr: never
    readonly isst: never
  }

  /** Zod 3. */
  readonly _type: Id
  readonly _output: Id
  readonly _input: Id
  readonly _def: never
  readonly _parse: (input: never) => never

  /** Valibot. */
  readonly kind: 'schema'
  readonly type: 'reference'
  readonly reference: (feature: { name: string }) => ReferenceSchema
  readonly expects: string
  readonly async: false
  readonly '~run': (dataset: ValibotDataset, config: unknown) => never
  readonly '~types'?: { readonly input: Id; readonly output: Id; readonly issue: never } | undefined
}

/**
 * Check if a value is a reference schema created by `reference()`.
 */
export function isReference(value: unknown): value is ReferenceSchema {
  return value !== null && typeof value === 'object' && (value as Record<symbol, unknown>)[REFERENCE_TAG] === true
}

/**
 * A field that holds the id of an item of another feature: a string or a number.
 *
 * It goes into the object schema of Zod, Valibot or ArkType. With Zod, `feature.fields` names the other feature
 * (`type: 'reference'`, `referenceTo`), for a dropdown in a form or a link in a table. Wrap it with the library to make
 * it optional: `z.optional(reference(users))`. The types of Zod 3 ask for the methods of its own class, so there it needs
 * `reference(users) as unknown as z.ZodType<string | number>`.
 *
 * @example
 * ```ts
 * import { defineFeature, reference } from '@pyreon/feature'
 *
 * const posts = defineFeature({
 *   name: 'posts',
 *   schema: z.object({
 *     title: z.string(),
 *     authorId: reference(users),
 *   }),
 *   api: '/api/posts',
 * })
 * ```
 */
export function reference(feature: { name: string }): ReferenceSchema {
  /** What is wrong with the value, if anything. */
  const refusal = (value: unknown): string | undefined =>
    typeof value === 'string' || (typeof value === 'number' && !Number.isNaN(value))
      ? undefined
      : `Expected string or number reference to ${feature.name}, got ${Number.isNaN(value) ? 'NaN' : typeof value}`

  const safeParse = (value: unknown): ParseAnswer => {
    const message = refusal(value)

    return message === undefined ? { success: true, data: value as Id } : { success: false, error: { issues: [{ message }] } }
  }

  const runZod = (payload: { value: unknown; issues: unknown[] }) => {
    const message = refusal(payload.value)
    if (message !== undefined) payload.issues.push({ code: 'custom', input: payload.value, message })

    return payload
  }

  return {
    [REFERENCE_TAG]: true,
    _featureName: feature.name,
    safeParse,
    safeParseAsync: async (value: unknown) => safeParse(value),
    '~standard': {
      version: 1,
      vendor: 'valibot',
      validate: (value: unknown) => {
        const message = refusal(value)

        return message === undefined ? { value } : { issues: [{ message }] }
      },
    },
    _zod: {
      def: { type: 'custom' },
      traits: new Set(['$ZodType']),
      bag: {},
      run: runZod,
      parse: runZod,
      toJSONSchema: () => ({ type: ['string', 'number'] }),
    },
    _def: { typeName: 'ZodString' },
    _parse(input: { data: unknown; path: unknown; parent: { common: { issues: unknown[] } } }) {
      const message = refusal(input.data)
      if (message === undefined) return { status: 'valid', value: input.data }
      input.parent.common.issues.push({ code: 'custom', path: input.path, message })

      return { status: 'aborted' }
    },
    kind: 'schema',
    type: 'reference',
    reference,
    expects: '(string | number)',
    async: false,
    '~run'(dataset: { typed?: boolean; value?: unknown; issues?: unknown[] }) {
      const message = refusal(dataset.value)
      dataset.typed = message === undefined
      if (message !== undefined) {
        ;(dataset.issues ??= []).push({
          kind: 'schema',
          type: 'reference',
          input: dataset.value,
          expected: '(string | number)',
          received: typeof dataset.value,
          message,
        })
      }

      return dataset
    },
  } as unknown as ReferenceSchema
}
