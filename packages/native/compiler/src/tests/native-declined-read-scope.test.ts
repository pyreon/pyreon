// Where a declaration that does not lower is "still read" (#5162 follow-up).
//
// The compile is refused when the component's FINISHED IR reads a declined declaration (`recordDeclinedReads`, raised per target by refusals.ts). The
// match is by scope, not by name: a closure parameter, a `<For>` item, a loop item or a local of the same name is
// another binding, so a declined `const r` whose only read the lowering drops (`void r`) stays a warning even when an
// unrelated `(r) => …` survives. A real read still refuses, with or without a shadowing parameter next to it.
//
// A declined declaration inside a `use*` hook refuses where the hook is inlined (same file or imported). A plain helper
// that calls a framework hook refuses when the emitted view calls it: a hook lowers only in a component or a `use*` hook,
// and the helper was emitted calling `useQuery(…)`, a name nothing declares natively.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transformOrRefusal, validateKotlinFiles, validateSwiftFilesWithStubs, type Refusable } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-declined-read-scope-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const TARGETS = ['swift', 'kotlin'] as const
let seq = 0

/** Every `.tsx` in `files` compiled for `target` with one module index; the compiled files' verdict when none is refused. */
function build(files: Record<string, string>, target: (typeof TARGETS)[number]): { out: Record<string, Refusable>; compile: string } {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const tsx = Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const moduleIndex = createModuleIndex({ compiledModules: tsx.map((n) => join(dir, n)) })
  const out: Record<string, Refusable> = {}
  for (const name of tsx) out[name] = transformOrRefusal(files[name]!, { target, filename: join(dir, name), moduleIndex })
  if (Object.values(out).some((o) => o.refused !== undefined)) return { out, compile: 'refused' }
  const codes = Object.values(out).map((o) => o.code)
  const v = target === 'swift' ? validateSwiftFilesWithStubs(codes) : validateKotlinFiles(codes)

  return { out, compile: v.ok ? '' : String(v.error) }
}

const RX = (body: string, view: string) => `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { rx } from '@pyreon/rx'
import { Stack, Text } from '@pyreon/primitives'
export function App() {
  const nums = signal([1, 2, 3])
  const items = signal([{ id: 'a' }])
  const r = rx.combine(nums, nums)
${body}
  return <Stack>${view}</Stack>
}
`

describe('a read is matched by scope, not by name', () => {
  it.each([
    ['an `.map((r) => …)` parameter', "<Text>{items().map((r) => r.id).join(',')}</Text>"],
    ['a `<For>` item', '<For each={() => items()} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>'],
  ])('a declined `r` read only by `void r`, next to %s named `r`, stays a warning and compiles', (_label, view) => {
    for (const target of TARGETS) {
      const { out, compile } = build({ 'src/App.tsx': RX('  void r', view) }, target)
      const app = out['src/App.tsx']!
      expect(app.refused, target).toBeUndefined()
      expect(app.warnings.join('\n'), target).toContain('rx.combine is not yet lowered to native')
      expect(compile, target).toBe('')
    }
  })

  it('a real read of the declined `r` is refused, also with a shadowing `(r) => …` beside it', () => {
    for (const view of ['<Text>{String(r())}</Text>', "<Text>{String(r())}</Text><Text>{items().map((r) => r.id).join(',')}</Text>"]) {
      for (const target of TARGETS) {
        const app = build({ 'src/App.tsx': RX('', view) }, target).out['src/App.tsx']!
        expect(app.refused, `${target} ${view}`).toMatch(/^\[Pyreon\] `r` is read in App, but its declaration/)
        expect(app.warnings.join('\n')).toContain('rx.combine is not yet lowered to native')
      }
    }
  })
})

// A same-file client whose `use` entry cannot lower: every request of it is declined.
const API = `import { createHttp } from '@pyreon/http'
import { refresh } from '@pyreon/http/middleware'
export type Items = { items: { id: string }[] }
const api = createHttp({ baseUrl: 'http://localhost:8091', use: [refresh({ refresh: async () => 'x' })] })
export const itemsRead = api.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
`

const HOOK = `function useItems() {
  const list = useQuery<Items>(() => itemsRead.query())
  return list
}`

const APP_READS = `export function App() {
  const l = useItems()
  return <Text>{String(l.data()?.items.length ?? 0)}</Text>
}
`

describe('a declined declaration outside the component body', () => {
  it('in a `use*` hook of the same file: refused where the hook is inlined, with the reason', () => {
    const src = `import { useQuery } from '@pyreon/query'
import { Text } from '@pyreon/primitives'
import { itemsRead, type Items } from './api'
${HOOK}
${APP_READS}`
    for (const target of TARGETS) {
      const app = build({ 'src/api.ts': API, 'src/App.tsx': src }, target).out['src/App.tsx']!
      expect(app.refused, target).toMatch(/^\[Pyreon\] `l` is read in App, but its declaration/)
      expect(app.warnings.join('\n')).toMatch(/refresh\(…\)/)
    }
  })

  it('in a `use*` hook imported from another file: refused the same way', () => {
    const files = {
      'src/api.ts': API,
      'src/hooks.tsx': `import { useQuery } from '@pyreon/query'
import { itemsRead, type Items } from './api'
export ${HOOK}
`,
      'src/App.tsx': `import { Text } from '@pyreon/primitives'
import { useItems } from './hooks'
${APP_READS}`,
    }
    for (const target of TARGETS) {
      const app = build(files, target).out['src/App.tsx']!
      expect(app.refused, target).toMatch(/^\[Pyreon\] `l` is read in App, but its declaration/)
      expect(app.warnings.join('\n')).toMatch(/refresh\(…\)/)
    }
  })

  it('a plain helper that calls a hook is refused, naming both ways out (it was emitted calling `useQuery`)', () => {
    const src = `import { useQuery } from '@pyreon/query'
import { Text } from '@pyreon/primitives'
import { itemsRead, type Items } from './api'
function count(): number {
  const list = useQuery<Items>(() => itemsRead.query())
  return list.data()?.items.length ?? 0
}
export function App() {
  return <Text>{String(count())}</Text>
}
`
    // With a client that lowers, too: the helper is the problem, not the request.
    for (const api of [API, API.replace(", use: [refresh({ refresh: async () => 'x' })]", '')]) {
      for (const target of TARGETS) {
        const app = build({ 'src/api.ts': api, 'src/App.tsx': src }, target).out['src/App.tsx']!
        expect(app.refused, target).toMatch(/`useQuery\(…\)` is called in `count`, a plain function/)
        expect(app.refused).toContain('Rename it `useCount`')
      }
    }
  })

  it('the same helper as a `use*` hook lowers and compiles', () => {
    const src = `import { useQuery } from '@pyreon/query'
import { Text } from '@pyreon/primitives'
import { itemsRead, type Items } from './api'
${HOOK}
${APP_READS}`
    for (const target of TARGETS) {
      const { out, compile } = build({ 'src/api.ts': API.replace(", use: [refresh({ refresh: async () => 'x' })]", ''), 'src/App.tsx': src }, target)
      expect(out['src/App.tsx']!.refused, target).toBeUndefined()
      expect(compile, target).toBe('')
    }
  })
})
