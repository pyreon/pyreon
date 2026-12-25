/**
 * Every middleware factory that zero exports is sorted: `PASSES_ON`, or a
 * middleware that may refuse a request for a page. The build warns about pages
 * that were written as files although the second kind stands in front of them.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { Middleware } from '@pyreon/server'
import { parseSync, type Program } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { createActionMiddleware } from '../actions'
import { createApiMiddleware } from '../api-routes'
import { cacheMiddleware, securityHeaders, varyEncoding } from '../cache'
import { compressionMiddleware } from '../compression'
import { corsMiddleware } from '../cors'
import { cspMiddleware } from '../csp'
import { PASSES_ON } from '../entry-source'
import { loggerMiddleware } from '../logger'
import { createOgImageMiddleware } from '../og-route'
import { createPreviewHandler, previewMiddleware } from '../preview'
import { seoMiddleware } from '../seo'
import { sessionMiddleware } from '../session'
import { testMiddleware } from '../testing'
import { webVitalsEndpoint } from '../web-vitals'

const PACKAGE = resolve(import.meta.dirname, '../..')

/**
 * These may refuse or redirect a request for a page. `compose` and `oncePerRequest` do what their arguments do;
 * `revalidateHandler` answers every request it gets, because it is the handler of an API route.
 */
const MAY_REFUSE = ['compose', 'createRouteMiddlewareDispatcher', 'oncePerRequest', 'rateLimitMiddleware', 'requireUser', 'revalidateHandler']

/** The declared type of each function and variable of a module: of what it returns, for a function. */
function declaredTypes(source: string, program: Program): Map<string, string> {
  const textOf = (node: { start: number; end: number } | null | undefined): string => (node ? source.slice(node.start, node.end) : '')
  const types = new Map<string, string>()
  for (const statement of program.body) {
    const node = statement.type === 'ExportNamedDeclaration' && statement.declaration ? statement.declaration : statement
    if (node.type === 'FunctionDeclaration' && node.id) types.set(node.id.name, textOf(node.returnType))
    if (node.type !== 'VariableDeclaration') continue
    for (const { id, init } of node.declarations) {
      if (id.type === 'Identifier') types.set(id.name, textOf(id.typeAnnotation ?? (init?.type === 'ArrowFunctionExpression' ? init.returnType : null)))
    }
  }

  return types
}

const known = new Map<string, Map<string, string>>()

/** The module behind an import of `file`: one of the package, or of the server package below it. */
function moduleOf(file: string, request: string): string | undefined {
  if (request === '@pyreon/server') return resolve(PACKAGE, '../../core/server/src/index.ts')

  return request.startsWith('.') ? ['.ts', '.tsx', '/index.ts'].map((end) => resolve(dirname(file), request) + end).find(existsSync) : undefined
}

/** The values a module exports, from itself or from the modules behind it, with those types. */
function exportsOf(file: string): Map<string, string> {
  const before = known.get(file)
  if (before) return before
  const types = new Map<string, string>()
  known.set(file, types)
  const source = readFileSync(file, 'utf-8')
  const { module, program } = parseSync(file, source, { sourceType: 'module' })
  const declared = declaredTypes(source, program)
  for (const { exportName, importName, localName, moduleRequest, isType } of module.staticExports.flatMap(({ entries }) => entries)) {
    if (isType) continue
    const name = exportName.name ?? 'default'
    if (!moduleRequest) types.set(name, declared.get(localName.name ?? '') ?? '')
    const behind = moduleRequest && moduleOf(file, moduleRequest.value)
    if (!behind) continue
    const from = exportsOf(behind)
    if (importName.kind === 'AllButDefault') for (const [inner, type] of from) types.set(inner, type)
    else types.set(name, from.get(importName.name ?? 'default') ?? '')
  }

  return types
}

/** A function that returns a `Middleware`, or one that takes the context; without a declared type, its name says it. */
const isFactory = ([name, type]: [name: string, type: string]): boolean => /Middleware\b|\(\s*ctx\b/.test(type) || (type === '' && /[mM]iddleware/.test(name))

describe('the middleware factories of zero', () => {
  it('are sorted by whether they may refuse a request for a page', () => {
    const { exports } = JSON.parse(readFileSync(resolve(PACKAGE, 'package.json'), 'utf-8')) as { exports: Record<string, { bun?: string }> }
    const entries = Object.values(exports).flatMap(({ bun }) => (bun && /\.tsx?$/.test(bun) ? [resolve(PACKAGE, bun)] : []))
    const factories = new Set(entries.flatMap((file) => [...exportsOf(file)].filter(isFactory).map(([name]) => name)))

    // A new one: add it to PASSES_ON in entry-source.ts and to the table below, or to MAY_REFUSE.
    expect([...factories].sort()).toEqual([...PASSES_ON, ...MAY_REFUSE].sort())
  })

  const secret = 'a-secret-of-at-least-thirty-two-characters'
  const letsThrough: Record<string, () => Middleware> = {
    cacheMiddleware: () => cacheMiddleware({ rules: [{ match: '/team', maxAge: 60 }] }),
    compressionMiddleware: () => compressionMiddleware(),
    corsMiddleware: () => corsMiddleware({ origin: 'https://other.test' }),
    createActionMiddleware: () => createActionMiddleware(),
    createApiMiddleware: () => createApiMiddleware([{ pattern: '/api/team', module: { GET: () => new Response('api') } }]),
    createOgImageMiddleware: () => createOgImageMiddleware([]),
    createPreviewHandler: () => createPreviewHandler({ secret, token: secret }),
    cspMiddleware: () => cspMiddleware({ directives: { defaultSrc: ["'self'"] } }),
    loggerMiddleware: () => loggerMiddleware({ level: 'none' }),
    previewMiddleware: () => previewMiddleware({ secret }),
    securityHeaders: () => securityHeaders(),
    seoMiddleware: () => seoMiddleware({ robots: {}, sitemap: { origin: 'https://site.test' } }),
    sessionMiddleware: () => sessionMiddleware({ secret }),
    varyEncoding: () => varyEncoding(),
    webVitalsEndpoint: () => webVitalsEndpoint('/api/vitals', () => {}),
  }

  it('in PASSES_ON let a request for a page through', async () => {
    expect(Object.keys(letsThrough).sort()).toEqual([...PASSES_ON].sort())
    for (const [name, make] of Object.entries(letsThrough)) {
      for (const path of ['/', '/team?tab=1']) expect([name, (await testMiddleware(make(), path)).response]).toEqual([name, undefined])
    }
  })
})
