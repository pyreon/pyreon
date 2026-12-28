/**
 * `@pyreon/http` × `@pyreon/validation`: after `carryFieldIssues()`
 * (`@pyreon/http/schema`), a `ClientError` is a field-issue carrier only for a
 * 400 / 422 whose body is `{ issues: [...] }`, and `fieldIssuesOf(err)` checks
 * and bounds that list. Before the call it is not a carrier, and the protocol
 * is not in `@pyreon/http`'s main entry at all.
 * Also: the response-schema formatter reads an adapter's dot-string issue path.
 */
import path from 'node:path'
import { zodSchema } from '@pyreon/validation'
import { fieldIssuesOf } from '@pyreon/validation/issues'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createHttp } from '../client'
import { mock } from '../mock'
import { carryFieldIssues, standardSchema } from '../schema'

const failing = (status: number, json: unknown) =>
  createHttp({ use: [mock([{ method: 'POST', path: '/posts', status, json }])] })
    .post('/posts', { json: { title: 'x' } })
    .json()
    .catch((err: unknown) => err)

const issue = { path: 'title', message: 'Too short', code: 'too_small', key: 'validate.string.min', params: { min: 3 } }

async function bundle(entry: string): Promise<string> {
  const esbuild = await import('esbuild')
  const result = await esbuild.build({
    stdin: { contents: entry, loader: 'ts', resolveDir: path.resolve(import.meta.dirname, '..') },
    bundle: true,
    format: 'esm',
    write: false,
    minify: true,
    treeShaking: true,
    external: ['@pyreon/*'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })

  return result.outputFiles[0]!.text
}

// Runs first: the opt-in installs the method on the shared prototype.
describe('before carryFieldIssues()', () => {
  it('a ClientError carries nothing, even for a 422 `{ issues }`', async () => {
    expect(fieldIssuesOf(await failing(422, { issues: [issue] }))).toBeUndefined()
  })

  it('the main entry has no protocol code; the schema subpath has it only with carryFieldIssues', async () => {
    expect(await bundle(`export * from './index'`)).not.toContain('pyreon.fieldIssues')
    expect(await bundle(`export { standardSchema } from './schema'`)).not.toContain('pyreon.fieldIssues')
    expect(await bundle(`export { carryFieldIssues } from './schema'`)).toContain('pyreon.fieldIssues')
  })
})

describe('http × validation: fieldIssuesOf(err)', () => {
  it('carryFieldIssues() is idempotent', () => {
    carryFieldIssues()
    expect(() => carryFieldIssues()).not.toThrow()
  })

  it('reads a 422 or 400 body `{ issues }` as FieldIssues', async () => {
    expect(fieldIssuesOf(await failing(422, { error: 'Invalid input', issues: [issue] }))).toEqual([issue])
    expect(fieldIssuesOf(await failing(400, { issues: [issue] }))).toEqual([issue])
  })

  it('401, 403, 404, 409 and a 5xx never carry field issues, whatever the body', async () => {
    for (const status of [401, 403, 404, 409, 500, 503]) {
      expect(fieldIssuesOf(await failing(status, { issues: [issue] }))).toBeUndefined()
    }
  })

  it('a body that is not `{ issues: [...] }`, or holds one malformed entry, carries none', async () => {
    expect(fieldIssuesOf(await failing(422, 'Bad Request'))).toBeUndefined()
    expect(fieldIssuesOf(await failing(422, [issue]))).toBeUndefined()
    expect(fieldIssuesOf(await failing(422, { issues: [issue, { path: 'body', message: { injected: true } }] }))).toBeUndefined()
  })
})

describe('response validation through a @pyreon/validation adapter', () => {
  // Bisect: with `issuePath` mapping over `issue.path` as an array (the code
  // before this change), the adapter's dot-string path threw
  // "issue.path.map is not a function" and that TypeError became the error's
  // cause — the message never named the failing field.
  it('names the failing field (the adapter path is already a dot-string)', async () => {
    const api = createHttp({ use: [mock([{ path: '/user', json: { address: { city: 1 } } }])], schema: standardSchema })
    const err = (await api
      .get('/user')
      .json(zodSchema(z.object({ address: z.object({ city: z.string() }) })))
      .catch((e: unknown) => e)) as Error & { cause?: unknown }
    expect(err.name).toBe('ResponseValidationError')
    expect(String((err.cause as Error | undefined)?.message ?? err.message)).toContain('address.city: ')
  })
})
