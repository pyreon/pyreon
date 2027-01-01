// @vitest-environment node
// `error()` of a query and of a mutation is "the error or `undefined`" on iOS and Android, as on the web.
// Run through the real `pyreon-native check` with the plugin of this package.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type CompilerPlugin, createCompiler, type NativeCompiler } from '@pyreon/native-compiler'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import { describe, expect, it } from 'vitest'
import queryPlugin from '../native-plugin'

/** `pyreon-native check`, by its path: `@pyreon/native-cli` is no dependency of this package. */
type Check = (options: { source: string; compiler: Pick<NativeCompiler, 'transform'> }) => { findings: { target: string; message: string }[] }
const { check } = (await import(join(import.meta.dirname, '../../../../native/cli/src/check.ts'))) as { check: Check }
/** A native mutation sends an endpoint of `@pyreon/http`, which is no dependency of this package either. */
const { default: httpPlugin } = (await import(join(import.meta.dirname, '../../../http/src/native-plugin.ts'))) as { default: CompilerPlugin }

const compiler = createCompiler({ plugins: [reactivityPlugin, httpPlugin, queryPlugin] })

/** What the check reports for an app that shows one text or the other by `test`. */
function findings(call: string, test: string) {
  const source = mkdtempSync(join(tmpdir(), 'pyreon-error-'))
  writeFileSync(
    join(source, 'Items.tsx'),
    `import { createHttp } from '@pyreon/http'
import { useInfiniteQuery, useMutation, useQuery } from '@pyreon/query'
import { Text } from '@pyreon/primitives'
const api = createHttp({ baseUrl: 'https://e.dev' })
const save = api.endpoint('POST /save')
type Page = { cursor: string }
export function Items() {
  const q = ${call}
  return <Text>{${test} ? 'fine' : 'failed'}</Text>
}
`,
  )
  const found = check({ source, compiler }).findings
  rmSync(source, { recursive: true, force: true })

  return found
}

describe.each([
  ['useQuery', "useQuery<Page>(() => ({ queryKey: ['a'], queryFn: async () => (await fetch('https://e.dev/a')).json() }))"],
  [
    'useInfiniteQuery',
    "useInfiniteQuery<Page>(() => ({ queryKey: ['a'], queryFn: ({ pageParam }) => fetch(`https://e.dev/a?c=${pageParam}`), initialPageParam: '0', getNextPageParam: (last) => last.cursor }))",
  ],
  ['useMutation', 'useMutation<Page>(save.mutation())'],
])('the error of %s on iOS and Android', (_name, call) => {
  it.each(['q.error() === undefined', 'q.error() == null', '!q.error()', 'q.error() !== null && q.error() !== undefined'])('accepts `%s`', (test) => {
    expect(findings(call, test)).toEqual([])
  })

  it.each(['q.error() === null', 'q.error() !== null'])('refuses `%s`, which the web answers the other way, and names `== null`', (test) => {
    const found = findings(call, test)
    expect(found.map((finding) => finding.target).sort()).toEqual(['kotlin', 'swift'])
    for (const { message } of found) {
      expect(message).toContain('`q.error(…)` (may be `undefined`)')
      expect(message).toContain('`== null`')
    }
  })
})
