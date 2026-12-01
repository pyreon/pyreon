/**
 * An operation named `process` keeps its public names and its output
 * typechecks (#4925 review).
 *
 * The queries module dev-gates the query-options hint on the bare global
 * `process.env.NODE_ENV` (the shape bundlers fold and
 * `pyreon/dev-guard-warnings` accepts), so it must not import an endpoint
 * bound to `process` under that name. Reserving `process` globally renamed the
 * operation everywhere instead: the endpoint export, `useProcess`, the MCP tool
 * name (a wire-level name) and the mock key. Now only that one import in the
 * queries module is aliased.
 */
import { cleanTypecheck, typecheckSpec } from './helpers/typecheck'

const ok = (schema: unknown) => ({ description: 'ok', content: { 'application/json': { schema } } })

const SPEC = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Jobs', version: '1' },
  servers: [{ url: 'https://jobs.test' }],
  paths: {
    // Parameterless read: its hook emits the dev-gated hint in the same module.
    '/process': {
      get: { operationId: 'process', tags: ['jobs'], responses: { 200: ok({ $ref: '#/components/schemas/Job' }) } },
      // A mutation whose invalidation target is `process`.
      post: { operationId: 'runProcess', tags: ['jobs'], responses: { 200: ok({ $ref: '#/components/schemas/Job' }) } },
    },
  },
  components: {
    schemas: { Job: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
  },
})

const NAME = 'operation-named-process'

afterAll(() => cleanTypecheck(NAME))

describe('an operation named process', () => {
  const { errors, result } = typecheckSpec(NAME, SPEC, {
    plugins: ['types', 'schemas', 'client', 'queries', 'mocks', 'faker', 'mcp'],
  })
  const file = (path: string): string => {
    const found = result.files.find((f) => f.path === path)
    if (!found) throw new Error(`not generated: ${path} (have ${result.files.map((f) => f.path).join(', ')})`)
    return found.contents
  }

  it('typechecks', () => {
    expect(errors, errors.join('\n')).toEqual([])
  })

  it('keeps the endpoint and hook names', () => {
    expect(file('endpoints/jobs.ts')).toMatch(/^export const process = /m)
    const queries = file('queries/jobs.ts')
    expect(queries).toMatch(/^export function useProcess</m)
    expect(queries).toMatch(/^export function useRunProcess\(/m)
  })

  it('aliases only the import in the queries module, so the gate reads the global', () => {
    const queries = file('queries/jobs.ts')
    expect(queries).toContain("import { process as process$ep, runProcess } from '../endpoints/jobs'")
    expect(queries).toContain("if (process.env.NODE_ENV !== 'production' && a !== undefined) lathe$queryOptionsInArgs('useProcess', a)")
    expect(queries).toContain('invalidates: [process$ep.key.prefix]')
    expect(queries).toContain('...process$ep.query(a, { key })')
  })

  it('keeps the MCP tool name and the mock key', () => {
    expect(file('mcp.ts')).toContain('name: "process",')
    expect(file('mocks.ts')).toMatch(/^export type MockedOperation = .*'process'/m)
  })
})
