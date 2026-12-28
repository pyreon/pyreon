/**
 * `carryFieldIssues()` (`@pyreon/http/schema`) patches `ClientError`, and the
 * client (`@pyreon/http`) throws it. They are two entry files, so the opt-in
 * works in an app only while the BUILD keeps one shared `ClientError`: a copy
 * inlined into `lib/schema.js` would be patched instead, with no error and no
 * issues on any field. The source tests cannot see that.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'

const lib = (file: string): string => path.resolve(import.meta.dirname, '../../lib', file)
const load = (file: string): Promise<unknown> => import(/* @vite-ignore */ pathToFileURL(lib(file)).href)

it('the built schema entry patches the ClientError the built client throws', async () => {
  expect(existsSync(lib('schema.js')), 'lib/ is missing: run `bun run build` in the package').toBe(true)
  const { createHttp } = (await load('index.js')) as typeof import('../index')
  const { mock } = (await load('mock.js')) as typeof import('../mock')
  const { carryFieldIssues } = (await load('schema.js')) as typeof import('../schema')
  const issues = [{ path: 'email', message: 'Taken' }]
  const api = createHttp({ use: [mock([{ path: '/user', status: 422, json: { issues } }])] })

  carryFieldIssues()
  const err: unknown = await api.get('/user').json().catch((e: unknown) => e)
  const read = (err as Record<symbol, unknown>)[Symbol.for('pyreon.fieldIssues')] as (() => unknown) | undefined

  expect(read?.call(err)).toEqual(issues)
})
