// @vitest-environment happy-dom
/**
 * Generated code passes `pyreon/dev-guard-warnings`, and its developer hints
 * do not ship to production (#4925).
 *
 * The `queries` plugin emitted `lathe$queryOptionsInArgs` with an ungated
 * `console.warn`: the hint shipped in production bundles, and any project that
 * lints its generated client with `@pyreon/lint` went red. The `validate:
 * 'warn'` warnings (client runtime, stream events) report in production on
 * purpose, as `@pyreon/http`'s do, so they carry the same documented
 * suppression `@pyreon/http` uses instead of a gate.
 *
 * Linted with the REAL rule over every generated TypeScript file of EVERY
 * built-in plugin, for each client, so a new emitted warning is covered
 * without naming it here.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { allRules, lintFile } from '@pyreon/lint'
import { h } from '@pyreon/core'
import type { HttpMiddleware } from '@pyreon/http'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { ALL_PLUGINS, resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import type { ClientName } from '../core/config'
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'

const RULE = 'pyreon/dev-guard-warnings'

const json = (schema: unknown) => ({ description: 'ok', content: { 'application/json': { schema } } })

const SPEC = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Things', version: '1' },
  servers: [{ url: 'https://things.test' }],
  paths: {
    '/things': {
      get: {
        operationId: 'listThings',
        tags: ['things'],
        responses: {
          200: json({ type: 'array', items: { $ref: '#/components/schemas/Thing' } }),
          404: json({ $ref: '#/components/schemas/Problem' }),
        },
      },
    },
  },
  components: {
    schemas: {
      Thing: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      Problem: { type: 'object', required: ['detail'], properties: { detail: { type: 'string' } } },
    },
  },
})

const STREAMS = readFileSync(join(__dirname, 'fixtures', 'streams.json'), 'utf8')

/** What the runtime test below emits to disk and loads. */
const PLUGINS = ['schemas', 'client', 'queries'] as const

/**
 * Every built-in plugin. With the `pyreon` client (the only one
 * `target: 'multiplatform'` accepts) the per-tag `*.native.tsx` modules are
 * emitted too; that target is additive, so the web output is the same.
 * `swift` / `kotlin` also write `.swift` / `.kt`, which no JS rule reads.
 */
function generated(spec: string, client: ClientName): { path: string; contents: string }[] {
  const target = client === 'pyreon' ? 'multiplatform' : 'web'
  return generate(spec, resolveConfig({ input: 'x', client, target, plugins: [...ALL_PLUGINS] })).files.filter(
    (f) => /\.tsx?$/.test(f.path),
  )
}

/** One file each TypeScript-emitting plugin writes, so the lint is not vacuous for any of them. */
const PLUGIN_OUTPUT = [
  'types.ts',
  'schemas.ts',
  'client.ts',
  'queries/things.ts',
  'mocks.ts',
  'faker.ts',
  'components.tsx',
  'atlas.scenarios.ts',
  'mcp.ts',
]

function findings(files: { path: string; contents: string }[]): string[] {
  return files.flatMap((f) =>
    lintFile(join('/gen', f.path), f.contents, allRules, { rules: { [RULE]: 'error' } }).diagnostics.map(
      (d) => `${f.path}:${d.span?.start ?? '?'} ${d.message.slice(0, 60)}`,
    ),
  )
}

describe('generated code passes pyreon/dev-guard-warnings', () => {
  for (const client of ['pyreon', 'fetch', 'axios', 'ky'] as const) {
    it(`client: ${client}`, () => {
      const files = [...generated(SPEC, client), ...generated(STREAMS, client)]
      // Not vacuous: every plugin's output is in the set, and it warns somewhere.
      const paths = new Set(files.map((f) => f.path))
      const expected = client === 'pyreon' ? [...PLUGIN_OUTPUT, 'things.native.tsx'] : PLUGIN_OUTPUT
      expect(expected.filter((p) => !paths.has(p))).toEqual([])
      expect(files.some((f) => f.contents.includes('console.warn('))).toBe(true)
      expect(findings(files)).toEqual([])
    })
  }

  it('the query-options hint is dev-gated in the function and at the call site', () => {
    const queries = generated(SPEC, 'pyreon')
      .filter((f) => f.path.startsWith('queries/'))
      .map((f) => f.contents)
      .join('\n')
    expect(queries).toContain('declare const process: { env: { NODE_ENV?: string } }')
    expect(queries).toMatch(
      /function lathe\$queryOptionsInArgs\(hook: string, args: object\): void \{\n {2}if \(process\.env\.NODE_ENV === 'production'\) return\n/,
    )
    expect(queries).toContain(
      "if (process.env.NODE_ENV !== 'production' && a !== undefined) lathe$queryOptionsInArgs('useListThings', a)",
    )
  })
})

describe('the query-options hint at runtime', () => {
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  }

  it('stays silent under NODE_ENV=production', async () => {
    const e = emitToDisk('dev-guard-warnings', SPEC, { plugins: [...PLUGINS] })
    const client = await e.load<{ setDevTransport(m: HttpMiddleware | null): void }>('client.ts')
    const queries = await e.load<{ useListThings: (args?: () => unknown) => unknown }>('queries/index.ts')
    client.setDevTransport((req) =>
      Promise.resolve({
        raw: new Response('[]', { headers: { 'content-type': 'application/json' } }),
        status: 200,
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        request: req,
      }),
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const previous = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    const host = document.createElement('div')
    document.body.appendChild(host)
    const Probe = () => {
      queries.useListThings(() => ({ staleTime: 5_000 }))
      return null
    }
    const dispose = mount(h(QueryClientProvider, { client: new QueryClient() }, () => h(Probe, null)), host)
    try {
      await settle()
      const calls = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('useListThings(args)'))
      expect(calls).toEqual([])
    } finally {
      process.env.NODE_ENV = previous
      warn.mockRestore()
      dispose()
      host.remove()
      client.setDevTransport(null)
      cleanEmitted('dev-guard-warnings')
    }
  })
})
