/**
 * The handler half of the action-call matrix (#5136): one row per way an
 * action can end. `action-call-matrix.test.ts` (browser: the direct call, the
 * enhanced `<Form>` and `useSubmission`, all through a real `createServer`)
 * and `action-call-server.test.ts` (server: the direct call) run the SAME rows,
 * so every caller is held to the action's declared result type.
 */
import { redirect } from '@pyreon/router'
import type { ActionContext, StandardSchemaV1 } from '../actions'
import { fail } from '../actions'

/** `{ title }`: a non-empty string. */
export const titleSchema: StandardSchemaV1<{ title: string }, { title: string }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      const title = (value as { title?: unknown } | null)?.title
      return typeof title === 'string' && title !== ''
        ? { value: { title } }
        : { issues: [{ message: 'Title is required', path: ['title'] }] }
    },
  },
}

/** What a caller must see. */
export type Expected =
  | { kind: 'value'; value: unknown }
  | { kind: 'failure'; status: number; data: unknown }
  | { kind: 'redirect'; to: string }
  | { kind: 'reject'; message: RegExp }

export interface HandlerCase {
  name: string
  /** A Standard Schema to validate the input with (`defineAction(schema, handler)`). */
  schema?: StandardSchemaV1
  handler: (input: unknown, ctx: ActionContext) => unknown
  /** The input the caller passes. */
  input: Record<string, string>
  expected: Expected
}

const RESPONSE_MISUSE = /\[Pyreon\] A server action (returned|threw) a Response/

export const handlerCases: HandlerCase[] = [
  {
    name: 'returns data',
    handler: () => ({ id: 1 }),
    input: {},
    expected: { kind: 'value', value: { id: 1 } },
  },
  {
    name: 'returns nothing',
    handler: () => undefined,
    input: {},
    expected: { kind: 'value', value: undefined },
  },
  {
    name: 'returns fail(409)',
    handler: () => fail(409, { error: 'Taken' }),
    input: {},
    expected: { kind: 'failure', status: 409, data: { error: 'Taken' } },
  },
  {
    name: 'returns fail(500): still a failure it returned, not a crash',
    handler: () => fail(500, { error: 'Upstream down' }),
    input: {},
    expected: { kind: 'failure', status: 500, data: { error: 'Upstream down' } },
  },
  {
    name: 'schema rejects the input (422)',
    schema: titleSchema,
    handler: () => ({ ok: true }),
    input: { title: '' },
    expected: {
      kind: 'failure',
      status: 422,
      data: {
        error: 'Invalid input',
        issues: [{ message: 'Title is required', path: 'title' }],
        fields: { title: ['Title is required'] },
      },
    },
  },
  {
    name: 'schema accepts the input',
    schema: titleSchema,
    handler: (input) => ({ saved: (input as { title: string }).title }),
    input: { title: 'Hello' },
    expected: { kind: 'value', value: { saved: 'Hello' } },
  },
  {
    name: 'throws redirect()',
    handler: () => redirect('/done', 303),
    input: {},
    expected: { kind: 'redirect', to: '/done' },
  },
  {
    name: 'throws an Error',
    handler: () => {
      throw new Error('boom')
    },
    input: {},
    expected: { kind: 'reject', message: /boom/ },
  },
  {
    name: 'throws a Response',
    handler: () => {
      throw new Response('nope', { status: 404 })
    },
    input: {},
    expected: { kind: 'reject', message: RESPONSE_MISUSE },
  },
  {
    name: 'returns a Response',
    handler: () => new Response('nope', { status: 404 }),
    input: {},
    expected: { kind: 'reject', message: RESPONSE_MISUSE },
  },
]
