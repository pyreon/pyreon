import { describe, expect, it } from 'vitest'
import { UpgradeStopped } from '../codemods/stop'
import { COMMAND, migrateOne, migrateProject } from './one-name-project'

/** `migrateProject` also runs the codemod on its own result and throws when that changes anything. */
function migrated(source: string): string {
  return migrateOne(source).code
}

describe('one-name-per-concept: names found by their type', () => {
  it('reads, optional chains and calls of a renamed result', () => {
    expect(
      migrated(`import { useForm } from '@pyreon/form'
import { useFetch } from '@pyreon/hooks'

export function Save() {
  const form = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })
  const users = useFetch<string[]>('/users')
  const maybe = form as typeof form | undefined

  return <button disabled={form.isSubmitting() || maybe?.isSubmitting() || users.isPending()}>{String(form.submitError())}</button>
}
`),
    ).toBe(`import { useForm } from '@pyreon/form'
import { useFetch } from '@pyreon/hooks'

export function Save() {
  const form = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })
  const users = useFetch<string[]>('/users')
  const maybe = form as typeof form | undefined

  return <button disabled={form.pending() || maybe?.pending() || users.pending()}>{String(form.error())}</button>
}
`)
  })

  it('destructuring keeps the local name', () => {
    const out = migrated(`import { useForm, useFormState } from '@pyreon/form'
const form = useForm({ initialValues: {}, onSubmit: () => {} })
const { isSubmitting, submitError: failed } = form
const busy = useFormState(form, ({ isSubmitting }) => isSubmitting)
export const show = () => isSubmitting() && failed() && busy()
`)
    expect(out).toContain('const { pending: isSubmitting, error: failed } = form')
    expect(out).toContain('({ pending: isSubmitting }) => isSubmitting')
    expect(out).toContain('isSubmitting() && failed() && busy()')
  })

  it('options in an object literal, a shorthand and a quoted name', () => {
    const out = migrated(`import { createHttp } from '@pyreon/http'
const timeout = 5000
const api = createHttp({ timeout, baseUrl: '/api' })
export const a = api.get('/a', { timeout: 1000 })
export const b = api.get('/b', { ['headers']: {}, timeout: false })
`)
    expect(out).toContain("createHttp({ timeoutMs: timeout, baseUrl: '/api' })")
    expect(out).toContain('{ timeoutMs: 1000 }')
    expect(out).toContain('timeoutMs: false')
    expect(out).toContain('const timeout = 5000')
  })

  it('an option of an inline type belongs to the function that takes it', () => {
    expect(migrated(`import { useClipboard } from '@pyreon/hooks'\nexport const c = useClipboard({ timeout: 2000 })\n`)).toContain('{ timeoutMs: 2000 }')
  })

  it('an option of an inline type belongs to the method that takes it', () => {
    expect(migrated(`import { kinetic } from '@pyreon/kinetic'\nexport const Rows = kinetic('ul').config({ timeout: 900 }).stagger({ interval: 75 })\n`)).toContain(
      ".config({ timeoutMs: 900 }).stagger({ intervalMs: 75 })",
    )
  })

  it('a JSX prop, also of a component with overloads', () => {
    const out = migrated(`import { List } from '@pyreon/elements'
const rows = [{ id: 1, name: 'a' }]
export const A = () => <List data={rows} itemKey="id" />
export const B = () => <List data={['a', 'b']} itemKey={(x) => x} />
export const C = () => <div itemKey="mine" />
`)
    expect(out).toContain('<List data={rows} by="id" />')
    expect(out).toContain("<List data={['a', 'b']} by={(x) => x} />")
    expect(out).toContain('<div itemKey="mine" />')
  })

  it('a prop in `h()` and the functions like it, which take any name', () => {
    const { code, byHand } = migrateOne(`import { type ComponentFn, h } from '@pyreon/core'
import { List } from '@pyreon/elements'
import { TransitionGroup } from '@pyreon/vue-compat'
import { createElement } from 'react'
import { show } from './show'
const key = (n: number) => n
const ready = { items: () => [1], keyFn: key, render: () => h('li', null) }
export const a = h(TransitionGroup, { items: () => [1], keyFn: key, render: () => h('li', { keyFn: 'mine' }) })
export const b = h(TransitionGroup as never, { keyFn: key } as never)
export const c = createElement(List, { data: ['a'], itemKey: (s: string) => s })
export const d = h(TransitionGroup, ready)
export const e = h(TransitionGroup, { ...ready, tag: 'ol' })
export const f = show(TransitionGroup, { keyFn: key })
export const g = h((props: { keyFn: number }) => h('b', props), { keyFn: 1 })
const Loose = TransitionGroup as unknown as ComponentFn
export const i = h(Loose, { keyFn: key })
export const j = h(Loose, { timeout: 5 })
`)
    expect(code).toContain("h(TransitionGroup, { items: () => [1], by: key, render: () => h('li', { keyFn: 'mine' }) })")
    expect(code).toContain('h(TransitionGroup as never, { by: key } as never)')
    expect(code).toContain("createElement(List, { data: ['a'], by: (s: string) => s })")
    expect(code).toContain('const ready = { items: () => [1], keyFn: key,')
    expect(code).toContain('show(TransitionGroup, { keyFn: key })')
    expect(code).toContain('{ keyFn: 1 })')
    expect(code).toContain('h(Loose, { keyFn: key })')
    expect(byHand.filter((line) => !line.includes('is not found'))).toEqual([
      'src/App.tsx:7: `keyFn` of `ready` is `by` where it goes: rename it here, and what else reads it. Seen in 2 places: src/App.tsx:11, src/App.tsx:12',
      'src/App.tsx:13: `keyFn` is `by` now, if this object holds the props of `TransitionGroup`',
      'src/App.tsx:16: `keyFn` of a value without a type: if it comes from @pyreon/vue-compat, it is `by` now',
    ])
  })

  it('leaves an object to a function that only has the name `h` or `createElement`', () => {
    const imports = `import { List } from '@pyreon/elements'
import { TransitionGroup } from '@pyreon/vue-compat'
const key = (n: number) => n
`
    const stays = (rest: string, listed: readonly string[] = []): void => {
      const { code, byHand } = migrateOne(`${imports}${rest}\n`)
      expect(code).toBe(`${imports}${rest}\n`)
      expect(byHand.filter((line) => !line.includes('is not found'))).toEqual(listed)
    }
    const ask = (line: number, name = 'keyFn', component = 'TransitionGroup'): string => `src/App.tsx:${line}: \`${name}\` is \`by\` now, if this object holds the props of \`${component}\``
    // Its own type has the name.
    stays('function h(c: unknown, o: { keyFn: (n: number) => number }) { return o.keyFn(1) }\nexport const a = h(TransitionGroup, { keyFn: key })')
    stays('const own = { createElement(c: unknown, o: { itemKey: string }) { return o.itemKey } }\nexport const a = own.createElement(List, { itemKey: "id" })')
    stays('export const a = (h: (c: unknown, o: { keyFn: unknown }) => void) => h(TransitionGroup, { keyFn: key })')
    // Its type takes anything.
    stays('function h(c: any, o: any) { return [c, o] }\nexport const a = h(TransitionGroup, { keyFn: key })', [ask(5)])
    stays('function h(c: unknown, o: Record<string, unknown>) { return o.keyFn }\nexport const a = h(TransitionGroup, { keyFn: key })', [ask(5)])
    stays('declare const doc: any\nexport const a = doc.createElement(TransitionGroup, { keyFn: key })', [ask(5)])
    stays("import { h } from './own'\nexport const a = h(TransitionGroup, { keyFn: key })", [ask(5)])
    stays("import { h } from 'other-library'\nexport const a = h(TransitionGroup, { keyFn: key })", [ask(5)])
    // The import is Pyreon's, the parameter is not.
    stays("import { h } from '@pyreon/core'\nexport const a = (h: (c: unknown, o: any) => void) => h(TransitionGroup, { keyFn: key })", [ask(5)])
    // No function of a component at all.
    stays("import { createHttp, type RequestOptions } from '@pyreon/http'\ndeclare function load(o: RequestOptions): void\ndeclare function h(run: (o: RequestOptions) => void, own: { timeout: number }): void\nh(load, { timeout: 5 })\ncreateHttp()")
  })

  it('renames in the functions of Pyreon, React and Preact, by their import', () => {
    const renamedIn = (rest: string): void => expect(migrated(`import { TransitionGroup } from '@pyreon/vue-compat'\nconst key = (n: number) => n\n${rest}\n`)).toContain('(TransitionGroup, { by: key })')
    renamedIn("import { h as el } from '@pyreon/core'\nexport const a = el(TransitionGroup, { keyFn: key })")
    renamedIn("import * as core from '@pyreon/core'\nexport const a = core.h(TransitionGroup, { keyFn: key })")
    renamedIn("import { jsx } from '@pyreon/core/jsx-runtime'\nexport const a = jsx(TransitionGroup, { keyFn: key })")
    renamedIn("import React from 'react'\nexport const a = React.createElement(TransitionGroup, { keyFn: key })")
    renamedIn("import { h } from 'preact'\nexport const a = h(TransitionGroup, { keyFn: key })")
  })

  it('a function that another file of the project passes on, or writes itself', () => {
    const source = "import { List } from '@pyreon/elements'\nimport { h } from './jsx'\nexport const a = h(List, { data: ['a'], itemKey: (name: string) => name })\n"
    const passedOn = migrateProject({ 'src/jsx.ts': "export { h } from '@pyreon/core'\n", 'src/App.tsx': source })
    expect(passedOn.files['src/App.tsx']).toBe(source.replace('itemKey', 'by'))
    const own = migrateProject({ 'src/jsx.ts': 'export const h = (type: unknown, options: object) => [type, options]\n', 'src/App.tsx': source })
    expect(own.files['src/App.tsx']).toBe(source)
    expect(own.byHand).toEqual(['src/App.tsx:3: `itemKey` is `by` now, if this object holds the props of `List`'])
  })

  it('leaves a prop that another overload, or the other component, has for itself', () => {
    const imports = `import { type ComponentFn, h } from '@pyreon/core'
import { TransitionGroup } from '@pyreon/vue-compat'
type P = Parameters<typeof TransitionGroup>[0]
declare const isOpen: boolean
`
    const own = `function Over(p: P): null
function Over(p: { keyFn: string; mine: 1 }): null
function Over(p: any) { return null }
const Loose = (p: Record<string, unknown>) => null
export const a = h(Over as never, { keyFn: 'x', mine: 1 })
export const b = h((isOpen ? TransitionGroup : Loose) as never, { keyFn: 'x' })
const Pick = isOpen ? TransitionGroup : Loose
export const c = <Pick tag="ul" items={() => [1]} keyFn={(n: number) => n} render={() => ({})} />
export const d = h(TransitionGroup as ComponentFn<{ keyFn: string }>, { keyFn: 'x' })
`
    const { code, byHand } = migrateOne(imports + own)
    expect(code).toBe(imports + own)
    expect(byHand).toEqual([
      ...[9, 10, 12].map((line) => `src/App.tsx:${line}: \`keyFn\` comes from more than one type here, and only one of them calls it \`by\` now`),
      'src/App.tsx:13: `keyFn` is `by` now, if this object holds the props of `TransitionGroup`',
    ])
  })

  it('never writes a name twice', () => {
    const source = `import { h } from '@pyreon/core'
import { createHttp } from '@pyreon/http'
import { TransitionGroup } from '@pyreon/vue-compat'
const key = (n: number) => n
export const a = h(TransitionGroup, { keyFn: key, by: 'mine' })
export const b = <TransitionGroup items={() => [1]} render={() => ({})} keyFn={key} by={key} />
export const c = createHttp({ timeout: 1, timeoutMs: 2 })
export const d = h(TransitionGroup, { keyFn: key, ['by']: 'mine' })
const mine = { by: 'mine' }
export const e = h(TransitionGroup, { keyFn: key, ...mine })
`
    const { code, byHand } = migrateOne(source)
    expect(code).toBe(source)
    expect(byHand).toEqual([
      'src/App.tsx:5: `keyFn` is `by` now, and both names stand here: keep one',
      'src/App.tsx:6: `keyFn` is `by` now, and both names stand here: keep one',
      'src/App.tsx:7: `timeout` is `timeoutMs` now, and both names stand here: keep one',
      'src/App.tsx:8: `keyFn` is `by` now, and both names stand here: keep one',
      'src/App.tsx:10: `keyFn` is `by` now, and both names stand here: keep one',
    ])
  })

  it('a prop of a component that is exported under another name', () => {
    const out = migrated(`import { TransitionGroup } from '@pyreon/vue-compat'
export const a = <TransitionGroup tag="ul" items={() => [{ id: 1 }]} keyFn={(it) => it.id} render={(it) => <li>{it.id}</li>} />
`)
    expect(out).toContain('by={(it) => it.id}')
  })

  it('type positions: an indexed access, Pick, an interface that extends the renamed one, a class field', () => {
    const out = migrated(`import type { FormState } from '@pyreon/form'
import { type RequestOptions, TimeoutError } from '@pyreon/http'
export type Busy = FormState<object>['isSubmitting']
export type Part = Pick<FormState<object>, 'isSubmitting' | 'values'>
export interface Mine extends RequestOptions { timeout: number; isSubmitting: string }
export const after = (e: unknown) => (e instanceof TimeoutError ? e.timeout : 0)
export const has = (f: FormState<object>) => 'submitError' in f && f['submitError']
`)
    expect(out).toContain("FormState<object>['pending']")
    expect(out).toContain("Pick<FormState<object>, 'pending' | 'values'>")
    expect(out).toContain('interface Mine extends RequestOptions { timeoutMs: number; isSubmitting: string }')
    expect(out).toContain('e.timeoutMs : 0')
    expect(out).toContain("'error' in f && f['error']")
  })

  it('the same word of the app or of another library stays', () => {
    const source = `import { run } from '@tanstack/query'
import { useQuery } from '@pyreon/query'
import { useForm } from '@pyreon/form'
const job = { isSubmitting: true, timeout: 5, stop: () => {} }
const done = run({ timeout: 5, isPending: false })
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
job.stop()
setTimeout(() => {}, job.timeout)
export const all = [job.isSubmitting, done.isPending, done.timeout, q.isPending(), q.isLoading(), useForm]
`
    expect(migrated(source)).toBe(source)
  })

  it('a renamed part of a nested object', () => {
    const out = migrated(`import { useFeatureForm } from '@pyreon/feature'
const form = useFeatureForm<{ a: string }>()
const { isLoading, loadError: failed } = form
export const x = () => form.isLoading() || form.loadError() || isLoading() || failed() || form.isSubmitting()
`)
    expect(out).toContain('const { record: { pending: isLoading }, record: { error: failed } } = form')
    expect(out).toContain('form.record.pending() || form.record.error() || isLoading() || failed() || form.pending()')
  })

  it('keeps comments, blank lines and CRLF', () => {
    const out = migrated("import { useForm } from '@pyreon/form'\r\n\r\nconst form = useForm({ initialValues: {}, onSubmit: () => {} })\r\nexport const a = form /* here */ . /* and */ isSubmitting /* there */ () // end\r\n")
    expect(out).toContain('form /* here */ . /* and */ pending /* there */ () // end\r\n')
    expect(out.replaceAll('\r\n', '')).not.toContain('\n')
  })

  it('plain JavaScript, where the types come from inference', () => {
    const { files } = migrateProject({ 'src/a.js': `import { useForm } from '@pyreon/form'\nconst form = useForm({ initialValues: {}, onSubmit() {} })\nexport const busy = () => form.isSubmitting()\n` })
    expect(files['src/a.js']).toContain('form.pending()')
  })

  it('a value that crosses files keeps its type', () => {
    const { files } = migrateProject({
      'src/form.ts': `import { useForm } from '@pyreon/form'\nexport const login = () => useForm({ initialValues: {}, onSubmit: () => {} })\n`,
      'src/page.ts': `import { login } from './form'\nexport const busy = login().isSubmitting\n`,
    })
    expect(files['src/page.ts']).toContain('login().pending')
  })
})

describe('one-name-per-concept: imports', () => {
  it('a renamed export and its uses; the local alias of an import stays', () => {
    const out = migrated(`import { setTheme, theme, ThemeToggle, toggleTheme as flip } from '@pyreon/zero'
export const A = () => <ThemeToggle class="x" />
export const b = { theme }
export const c = () => (theme() === 'dark' ? setTheme('light') : flip())
`)
    expect(out).toBe(`import { setColorMode, colorMode, ColorModeToggle, toggleColorMode as flip } from '@pyreon/zero'
export const A = () => <ColorModeToggle class="x" />
export const b = { theme: colorMode }
export const c = () => (colorMode() === 'dark' ? setColorMode('light') : flip())
`)
  })

  it('imports under the old name when the new one is taken in the file', () => {
    const out = migrated(`import { theme } from '@pyreon/zero'\nexport const colorMode = 1\nexport const a = () => theme()\n`)
    expect(out).toContain("import { colorMode as theme } from '@pyreon/zero'")
    expect(out).toContain('() => theme()')
  })

  it('a type that moved to another package', () => {
    expect(migrated(`import type { SignalLike } from '@pyreon/code'\nexport const f = (s: SignalLike<string>) => s()\n`)).toBe(
      `import type { Signal } from '@pyreon/reactivity'\nexport const f = (s: Signal<string>) => s()\n`,
    )
    expect(migrated(`import { signalOf } from './own'\nimport type { SignalLike } from '@pyreon/code'\nimport { effectScope } from '@pyreon/reactivity'\nexport const f = (s: SignalLike<string>) => [signalOf, effectScope, s]\n`)).toBe(
      `import { signalOf } from './own'\nimport { effectScope, type Signal } from '@pyreon/reactivity'\nexport const f = (s: Signal<string>) => [signalOf, effectScope, s]\n`,
    )
  })

  it('says what the new type asks for that the old one did not', () => {
    const { code, byHand } = migrateOne(`import type { SignalLike } from '@pyreon/code'\nexport const read = (s: SignalLike<string>) => s()\n`)
    expect(code).toBe(`import type { Signal } from '@pyreon/reactivity'\nexport const read = (s: Signal<string>) => s()\n`)
    expect(byHand).toEqual([expect.stringMatching(/^src\/App\.tsx:1: `SignalLike` is `Signal` now, which has `peek`/)])
  })

  it('several types that leave one import, at its end and in its middle', () => {
    expect(migrated(`import { useMode, type ThemeMode, type ThemeModeInput } from '@pyreon/ui-core'\nexport const f = (a: ThemeMode, b: ThemeModeInput) => [useMode, a, b]\n`)).toBe(
      `import type { ColorMode, ColorModeInput } from '@pyreon/core'\nimport { useMode } from '@pyreon/ui-core'\nexport const f = (a: ColorMode, b: ColorModeInput) => [useMode, a, b]\n`,
    )
    expect(migrated(`import { type ThemeMode, type ThemeModeInput, useMode } from '@pyreon/ui-core'\nexport const f = (a: ThemeMode, b: ThemeModeInput) => [useMode, a, b]\n`)).toContain(
      `import { useMode } from '@pyreon/ui-core'\n`,
    )
  })

  it('uses the new name the file imports already', () => {
    expect(
      migrated(`import type { SignalLike } from '@pyreon/code'\nimport type { Signal } from '@pyreon/reactivity'\nexport type Both = [Signal<1>, SignalLike<2>]\n`),
    ).toBe(`import type { Signal } from '@pyreon/reactivity'\nexport type Both = [Signal<1>, Signal<2>]\n`)
  })

  it('a function that moved between the entries of a package', () => {
    expect(migrated(`import { getRequest, runWithRequest } from '@pyreon/http/server'\nexport const a = () => runWithRequest({ url: '' }, () => getRequest()?.url)\n`)).toBe(
      `import { getAmbientRequest } from '@pyreon/http'\nimport { runWithRequest } from '@pyreon/http/server'\nexport const a = () => runWithRequest({ url: '' }, () => getAmbientRequest()?.url)\n`,
    )
  })

  it('names of a module that is read as a whole: a new name is written, one that moved is listed', () => {
    const { code, byHand } = migrateOne(`import * as http from '@pyreon/http/server'
import * as ui from '@pyreon/ui-core'
import * as zero from '@pyreon/zero'
export const url = () => http.getRequest()?.url
export type Mode = ui.ThemeMode
export type Toggle = typeof zero.toggleTheme
export const later = async () => {
  const { toggleTheme, setTheme: set } = await import('@pyreon/zero')
  const { getRequest } = await import('@pyreon/http/server')
  return [toggleTheme, set, getRequest]
}
`)
    expect(code).toContain('typeof zero.toggleColorMode')
    expect(code).toContain('const { toggleColorMode: toggleTheme, setColorMode: set } = await')
    expect(code).toContain('const { getRequest } = await')
    expect(byHand).toEqual([
      'src/App.tsx:4: `getRequest` is `getAmbientRequest` of `@pyreon/http` now: import it from there',
      'src/App.tsx:5: `ThemeMode` is `ColorMode` of `@pyreon/core` now: import it from there',
      'src/App.tsx:9: `getRequest` is `getAmbientRequest` of `@pyreon/http` now: import it from there',
    ])
  })

  it('a subpath, a namespace import and a re-export the app keeps', () => {
    const out = migrated(`import * as zero from '@pyreon/zero'\nexport { toggleTheme } from '@pyreon/zero/theme'\nexport const a = zero.theme\nexport const b = () => import('@pyreon/zero/theme')\n`)
    expect(out).toContain("export { toggleColorMode as toggleTheme } from '@pyreon/zero/color-mode'")
    expect(out).toContain('zero.colorMode')
    expect(out).toContain("import('@pyreon/zero/color-mode')")
  })
})

describe('one-name-per-concept: values', () => {
  it('`null` of error() is `undefined`: compared directly, through a const, destructured, in a test', () => {
    const out = migrated(`import { useQuery } from '@pyreon/query'
declare const expect: (v: unknown) => { toBeNull(): void; toBe(v: unknown): void; not: { toBeNull(): void } }
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
const { error } = q
const now = q.error()
export const a = () => q.error() === null || null !== error() || q.error.peek() === null || q.error() == null
export const b = () => now === null || q.data() === null
expect(q.error()).toBeNull()
expect(error()).not.toBeNull()
expect(q.error()).toBe(null)
`)
    expect(out).toContain('q.error() === undefined || undefined !== error() || q.error.peek() === undefined || q.error() == null')
    expect(out).toContain('now === undefined || q.data() === null')
    expect(out).toContain('expect(q.error()).toBeUndefined()')
    expect(out).toContain('expect(error()).not.toBeUndefined()')
    expect(out).toContain('expect(q.error()).toBe(undefined)')
  })

  it('seconds became milliseconds: a number that is written where the option is given', () => {
    const { code, byHand } = migrateOne(`import { type RateLimitConfig, rateLimitMiddleware } from '@pyreon/zero'
export const a = rateLimitMiddleware({ max: 5, window: 60, keyFn: () => 'x' })
export const b = rateLimitMiddleware({ 'window': 15 * 60 })
export const c = rateLimitMiddleware({ window: 60 + 5 })
export const d: Record<string, RateLimitConfig> = { login: { window: 0.5 } }
const e = { window: 900 } satisfies RateLimitConfig
export const f = rateLimitMiddleware(e)
`)
    expect(code).toContain("{ max: 5, windowMs: 60_000, key: () => 'x' }")
    expect(code).toContain("{ 'windowMs': 15 * 60 * 1000 }")
    expect(code).toContain('{ windowMs: (60 + 5) * 1000 }')
    expect(code).toContain('{ login: { windowMs: 500 } }')
    expect(code).toContain('const e = { windowMs: 900_000 } satisfies RateLimitConfig')
    expect(byHand).toEqual([])
  })

  it('positional settings became one options object', () => {
    const out = migrated(`import { useEventListener, useIdle, useWindowResize } from '@pyreon/hooks'
declare const el: HTMLElement
declare const options: { events: string[] }
const debounceMs = 100
export const a = useIdle(30_000)
export const b = useIdle(30_000, { initialState: true })
export const c = useIdle(30_000, options)
export const d = useIdle()
export const e = useWindowResize(debounceMs)
useEventListener('scroll', () => {}, undefined, el)
useEventListener('scroll', () => {}, { passive: true }, () => el)
useEventListener('scroll', () => {}, true, el)
useEventListener('scroll', () => {}, { passive: true })
`)
    expect(out).toContain('a = useIdle({ timeoutMs: 30_000 })')
    expect(out).toContain('b = useIdle({ timeoutMs: 30_000, initialState: true })')
    expect(out).toContain('c = useIdle({ timeoutMs: 30_000, ...options })')
    expect(out).toContain('d = useIdle()')
    expect(out).toContain('e = useWindowResize({ debounceMs })')
    expect(out).toContain("useEventListener('scroll', () => {}, { target: el })")
    expect(out).toContain("useEventListener('scroll', () => {}, { passive: true, target: () => el })")
    expect(out).toContain("useEventListener('scroll', () => {}, { capture: true, target: el })")
    expect(out).toContain("useEventListener('scroll', () => {}, { passive: true })\n")
  })

  it('a name inside a positional setting changes too', () => {
    const out = migrated(`import { useAuth, useEventListener, useIdle } from '@pyreon/hooks'
import { useForm } from '@pyreon/form'
import { useIsActive } from '@pyreon/router'
const form = useForm({ initialValues: {}, onSubmit() {} })
const auth = useAuth()
export const a = useIdle(form.isSubmitting() ? 1 : 2, { initialState: form.isSubmitting() })
export const b = useIdle(auth.isSigningIn ? 1 : 2)
export const c = useIdle(1, { initialState: auth.isAuthenticated })
useEventListener('scroll', () => useIdle(3), { passive: form.isSubmitting() }, () => (form.isSubmitting() ? null : document))
export const d = useIsActive('/', auth.isAuthenticated)
`)
    expect(out).toContain('a = useIdle({ timeoutMs: form.pending() ? 1 : 2, initialState: form.pending() })')
    expect(out).toContain('b = useIdle({ timeoutMs: auth.pending() ? 1 : 2 })')
    expect(out).toContain('c = useIdle({ timeoutMs: 1, initialState: auth.isAuthenticated() })')
    expect(out).toContain("d = useIsActive('/', { exact: auth.isAuthenticated() })")
    expect(out).toContain("useEventListener('scroll', () => useIdle({ timeoutMs: 3 }), { passive: form.pending(), target: () => (form.pending() ? null : document) })")
  })

  it('`export {}` stays: without it the file is a script and its names are global', () => {
    const out = migrated(`import { useIdle } from '@pyreon/hooks'
useIdle(5)
export {}
`)
    expect(out).toContain('useIdle({ timeoutMs: 5 })\nexport {}\n')
    expect(migrated('const pending = 1\nexport {};\n')).toBe('const pending = 1\nexport {};\n')
  })

  it('a call through a namespace or a dynamic import, but no method that has the name', () => {
    const out = migrated(`import * as hooks from '@pyreon/hooks'
const mine = { useIdle: (ms: number) => ms }
export const a = [hooks.useIdle(5), mine.useIdle(5)]
export const b = async () => (await import('@pyreon/hooks')).useIdle(5)
`)
    expect(out).toContain('a = [hooks.useIdle({ timeoutMs: 5 }), mine.useIdle(5)]')
    expect(out).toContain("(await import('@pyreon/hooks')).useIdle({ timeoutMs: 5 })")
  })

  it('the path of an image and the search index', () => {
    const out = migrated(`import { ogImagePath } from '@pyreon/zero/og-image'
import { loadSearchIndex, useSearch } from '@pyreon/zero-content'
declare const mine: typeof fetch
export const a = [ogImagePath('hero'), ogImagePath('hero', 'de'), ogImagePath('hero', undefined, 'images', 'jpeg')]
export const b = [loadSearchIndex(), loadSearchIndex('/index.json', mine), useSearch({ fetchFn: mine })]
`)
    expect(out).toContain("[ogImagePath('hero'), ogImagePath('hero', { locale: 'de' }), ogImagePath('hero', { outDir: 'images', format: 'jpeg' })]")
    expect(out).toContain("[loadSearchIndex(), loadSearchIndex('/index.json', { fetch: mine }), useSearch({ fetch: mine })]")
  })

  it('the settings of @pyreon/auth too, with the options that were there before or behind them', () => {
    const out = migrated(`import { createAuth, discover, exchangeCode, sessionCookie, signSession, type FetchLike, type RequestOptions } from '@pyreon/auth'
declare const send: FetchLike
declare const options: RequestOptions
declare const perhaps: { timeoutMs: number } | { signal: AbortSignal } | undefined
declare const secrets: string[]
const now = 5
export const a = discover('https://a.dev', send)
export const b = discover('https://a.dev', undefined, { timeoutMs: 5 })
export const c = discover('https://a.dev', send, options)
export const d = exchangeCode({ issuer: 'i' }, {}, {}, 'code', (url, init) => send(url, init), { timeoutMs: 5 })
export const e = signSession({ sub: '1' }, { secrets }, now)
export const f = signSession({ sub: '1' }, { secrets })
export const g = sessionCookie('sid', 'v', 3600)
export const h = createAuth().error() === null
export const i = discover('https://a.dev', send, perhaps)
export const j = discover('https://a.dev', undefined, perhaps)
`)
    expect(out).toContain("a = discover('https://a.dev', { fetch: send })")
    expect(out).toContain("b = discover('https://a.dev', { timeoutMs: 5 })")
    expect(out).toContain("c = discover('https://a.dev', { fetch: send, ...options })")
    expect(out).toContain("'code', { fetch: (url, init) => send(url, init), timeoutMs: 5 })")
    expect(out).toContain("e = signSession({ sub: '1' }, { secrets, now })")
    expect(out).toContain("f = signSession({ sub: '1' }, { secrets })")
    expect(out).toContain("g = sessionCookie('sid', 'v', { maxAge: 3600 })")
    expect(out).toContain('h = createAuth().error() === undefined')
    expect(out).toContain("i = discover('https://a.dev', { fetch: send, ...perhaps })")
    expect(out).toContain("j = discover('https://a.dev', { ...perhaps })")
  })

  it('CSS custom properties, in style sheets, strings and style objects; class names stay', () => {
    const { files } = migrateProject({
      'package.json': JSON.stringify({ dependencies: { '@pyreon/calendar': '0.59.0', '@pyreon/kinetic': '0.59.0', '@pyreon/command': '0.59.0' } }),
      'src/a.css': `.pcal { --pcal-accent: red; color: var(--pcal-fg); --my--pcal-x: 1; }\n.k { transition-delay: calc(var(--stagger-index) * var(--stagger-interval)); }\n`,
      'src/a.tsx': `export const s = { '--pcmd-width': '10px' }\nexport const c = 'pcmd-panel'\n`,
    })
    expect(files['src/a.css']).toBe(
      `.pcal { --pyreon-calendar-accent: red; color: var(--pyreon-calendar-fg); --my--pcal-x: 1; }\n.k { transition-delay: calc(var(--pyreon-kinetic-index) * var(--pyreon-kinetic-interval)); }\n`,
    )
    expect(files['src/a.tsx']).toBe(`export const s = { '--pyreon-command-width': '10px' }\nexport const c = 'pcmd-panel'\n`)
  })
})

describe('one-name-per-concept: a value that became an accessor', () => {
  it('reads become calls', () => {
    const { code, byHand } = migrateOne(`import { useAuth } from '@pyreon/hooks'
export function Name() {
  const auth = useAuth()

  return <p title={auth.status}>{auth.isSigningIn ? 'wait' : auth.user?.name}{auth.error !== null && auth.error}</p>
}
`)
    expect(code).toContain("<p title={auth.status()}>{auth.pending() ? 'wait' : auth.user()?.name}{auth.error() !== undefined && auth.error()}</p>")
    expect(byHand).toEqual(['src/App.tsx:5: TypeScript does not remember a test of `error()`: keep the value in a const and test that'])
  })

  it('a destructured value is called at every use in its function', () => {
    const { code, byHand } = migrateOne(`import { useAuth } from '@pyreon/hooks'
export function Name() {
  const { user, isSigningIn, error } = useAuth()
  const props = { user }
  if (error !== null) return <p>failed</p>

  return <p title={props.user?.name}>{user ? 'in' : isSigningIn ? 'wait' : 'out'}</p>
}
`)
    expect(code).toContain('const { user, pending: isSigningIn, error } = useAuth()')
    expect(code).toContain('const props = { user: user() }')
    expect(code).toContain('if (error() !== undefined) return')
    expect(code).toContain("{user() ? 'in' : isSigningIn() ? 'wait' : 'out'}")
    expect(byHand).toEqual([])
  })

  it('a use in a handler is changed and listed: it reads the value of that moment now', () => {
    const { code, byHand } = migrateOne(`import { useAuth } from '@pyreon/hooks'
export function Out() {
  const { user, signOut } = useAuth()

  return <button onClick={() => { signOut(); console.log(user) }}>out</button>
}
`)
    expect(code).toContain('console.log(user())')
    expect(byHand).toEqual(['src/App.tsx:5: `user()` is read when this function runs: before, it was the value from when the component was set up'])
  })

  it('a destructured value it cannot follow is listed and left', () => {
    const source = `import { useAuth } from '@pyreon/hooks'
export const { user } = useAuth()
export function A() {
  let { status } = useAuth()
  const { error = 'none' } = useAuth()
  status = 'mine'

  return [status, error]
}
`
    const { code, byHand } = migrateOne(source)
    expect(code).toBe(source)
    expect(byHand).toEqual([2, 4, 5].map((line, i) => `src/App.tsx:${line}: \`${['user', 'status', 'error'][i]}\` is an accessor now: call it where you read it`))
  })
})

describe('one-name-per-concept: what it leaves to the developer', () => {
  it('an untyped value, with its line', () => {
    const { code, byHand } = migrateOne(`import { useForm } from '@pyreon/form'
export const busy = (form: any) => form.isSubmitting()
export const make = useForm
`)
    expect(code).toContain('form.isSubmitting()')
    expect(byHand).toEqual(['src/App.tsx:2: `isSubmitting` of a value without a type: if it comes from @pyreon/form, it is `pending` now'])
  })

  it('an object that is built elsewhere and handed over or spread', () => {
    const { code, byHand } = migrateOne(`import { createHttp } from '@pyreon/http'
const options = { timeout: 5000 }
export const a = createHttp(options)
export const b = createHttp({ baseUrl: '/', ...options })
`)
    expect(code).toContain('const options = { timeout: 5000 }')
    expect(byHand).toEqual(['src/App.tsx:2: `timeout` of `options` is `timeoutMs` where it goes: rename it here, and what else reads it. Seen in 2 places: src/App.tsx:3, src/App.tsx:4'])
  })

  describe('an object of the project that many places hand over is listed once, where its member is declared', () => {
    const calls = (what: string, count: number): string =>
      `import { createHttp } from '@pyreon/http'\nimport { calm, late, make, options, via } from '../../api/src/http'\nconst http = createHttp()\n${Array.from({ length: count }, (_, i) => `export const c${i} = http.get('/${i}', ${what})\n`).join('')}export { calm, late, make, options, via }\n`
    const API = `export interface CallOptions { timeout?: number }
export function via(slow: boolean): { timeout?: number | false } { return slow ? { timeout: 9 } : {} }
export const late = (n: number) => ({ timeout: n })
export const calm = (): CallOptions => ({ timeout: 90 })
export const make = { options: (n: number) => ({ timeout: n }) }
export const options = { http: { timeout: 1 } }
`
    const project = (files: Readonly<Record<string, string>>): string[] => migrateProject({ 'api/src/http.ts': API, ...files }).byHand

    it('with the number of places, and the first three', () => {
      expect(project({ 'venues/src/b.ts': calls('{ ...via(true) }', 4), 'venues/src/a.ts': calls('{ headers: {}, ...via(false) }', 1) })).toEqual([
        'api/src/http.ts:2: `timeout` of `via()` is `timeoutMs` where it goes: rename it here, and what else reads it. Seen in 5 places: venues/src/a.ts:4, venues/src/b.ts:4, venues/src/b.ts:5 …',
      ])
    })

    it.each([
      ['late(5)', 3, 'late()'],
      ['calm()', 1, 'CallOptions'],
      ['make.options(5)', 5, 'options()'],
      ['options.http', 6, 'http'],
      ['{ ...{ ...late(5), headers: {} } }', 3, 'late()'],
    ])('by the name the project gives it: %s', (what, line, owner) => {
      expect(project({ 'venues/src/a.ts': calls(what, 2) })).toEqual([
        `api/src/http.ts:${line}: \`timeout\` of \`${owner}\` is \`timeoutMs\` where it goes: rename it here, and what else reads it. Seen in 2 places: venues/src/a.ts:4, venues/src/a.ts:5`,
      ])
    })

    it('without a name when the project gives none', () => {
      const { byHand } = migrateOne(`import { createHttp } from '@pyreon/http'\nconst run = <T,>(make: () => T): T => make()\nexport const a = createHttp(run(() => ({ timeout: 5 })))\n`)
      expect(byHand).toEqual(['src/App.tsx:3: `timeout` is `timeoutMs` where it goes: rename it here, and what else reads it. Seen in src/App.tsx:3'])
    })
  })

  it('an object with a type of another package is listed at each place: the project cannot rename it there', () => {
    const { byHand } = migrateOne(`import { createHttp } from '@pyreon/http'\nimport { run } from '@tanstack/query'\nconst got = run({ isPending: true })\nexport const a = createHttp(got)\nexport const b = createHttp({ ...got })\nconst both: typeof got & { timeout?: 5 } = got\nexport const c = createHttp(both)\n`)
    const listed = (line: number, name: string): string => `src/App.tsx:${line}: \`${name}\` has \`timeout\`, which is \`timeoutMs\` where it goes: rename it where the object is built`
    expect(byHand).toEqual([listed(4, 'got'), listed(5, 'got'), listed(7, 'both')])
  })

  it('`null` next to a value without a type names the packages it can come from', () => {
    const { code, byHand } = migrateOne(`import { useQuery } from '@pyreon/query'
import { useForm } from '@pyreon/form'
export const failed = (q: any) => q.error() !== null
export const sent = (f: any) => f.isSubmitting() !== null
export const make = [useQuery, useForm]
`)
    expect(code).toContain('q.error() !== null')
    expect(byHand).toEqual([
      'src/App.tsx:3: `error` of a value without a type: if it comes from @pyreon/query, it gives `undefined` now, not `null`: compare with `== null`, or with `undefined`',
      'src/App.tsx:4: `isSubmitting` of a value without a type: if it comes from @pyreon/form, it is `pending` now',
    ])
  })

  it('options without a type, and a key that is only known when the code runs', () => {
    const { byHand } = migrateOne(`import { useForm } from '@pyreon/form'
import { createHttp } from '@pyreon/http'
declare const options: any
declare const key: 'values' | 'isSubmitting'
declare const list: { timeout: number }[]
const form = useForm({ initialValues: {}, onSubmit: () => {} })
export const http = createHttp(options)
export const value = form[key]
export const first = list[0]
`)
    expect(byHand).toEqual([
      'src/App.tsx:7: `options` has no type here: if it was built with an old name, rename it there: `timeout` is `timeoutMs` now',
      'src/App.tsx:8: the name in `key` can be an old one: `isSubmitting` is `pending` now, `submitError` is `error` now',
    ])
  })

  it('a result that a test writes by hand', () => {
    const { byHand } = migrateOne(`import type { UseAuthResult } from '@pyreon/hooks'
import type { UseQueryResult } from '@pyreon/query'
export const auth: Partial<UseAuthResult<string>> = {
  user: 'Ada',
  status: 'in',
}
export const query = { error: () => null } as unknown as UseQueryResult<number>
export const fine = { error: () => undefined } as unknown as UseQueryResult<number>
`)
    expect(byHand).toEqual([
      'src/App.tsx:4: `user` is `user()` now: give a function that returns the value',
      'src/App.tsx:5: `status` is `status()` now: give a function that returns the value',
      'src/App.tsx:7: `error` gives `undefined` now, not `null`, when there is nothing',
    ])
  })

  it('the names a matcher expects on a renamed value', () => {
    const { byHand } = migrateOne(`import { useForm } from '@pyreon/form'
declare const expect: (v: unknown) => { toHaveProperty(name: string): void; toMatchObject(v: object): void }
const form = useForm({ initialValues: {}, onSubmit: () => {} })
expect(form).toHaveProperty('isSubmitting')
expect(form).toHaveProperty('values')
expect(form).toMatchObject({ values: 1, 'submitError': 2 })
expect({ isSubmitting: 1 }).toHaveProperty('isSubmitting')
`)
    expect(byHand).toEqual(['src/App.tsx:4: `isSubmitting` is `pending` now', 'src/App.tsx:6: `submitError` is `error` now'])
  })

  it('does not load TypeScript for a project without any of the names', () => {
    expect(migrateProject({ 'src/a.ts': 'export const a = 1\n' })).toEqual({ files: { 'src/a.ts': 'export const a = 1\n' }, byHand: [] })
  })
})

describe('one-name-per-concept: a name the app gives itself', () => {
  const USE = `import { theme } from './ui'\nimport * as ui from './ui'\nexport const now = () => [theme(), ui.theme()]\n`

  it.each([
    ['export … from', `export { theme } from '@pyreon/zero/theme'\n`, `export { colorMode as theme } from '@pyreon/zero/color-mode'\n`],
    ['import and export', `import { theme } from '@pyreon/zero/theme'\nexport { theme }\n`, `import { colorMode } from '@pyreon/zero/color-mode'\nexport { colorMode as theme }\n`],
  ])('a named re-export keeps its name, and its importers stay: %s', (_form, ui, next) => {
    const { files, byHand } = migrateProject({ 'src/ui.ts': ui, 'src/use.ts': USE })
    expect(files['src/ui.ts']).toBe(next)
    expect(files['src/use.ts']).toBe(USE)
    expect(byHand).toEqual([])
  })

  it('also through a second file with `export *` or a second named re-export', () => {
    const use = `import { theme } from './all'\nimport { theme as other } from './again'\nexport const now = () => [theme(), other()]\n`
    const { files } = migrateProject({
      'src/ui.ts': `export { theme } from '@pyreon/zero/theme'\n`,
      'src/all.ts': `export * from './ui'\n`,
      'src/again.ts': `export { theme } from './all'\n`,
      'src/use.ts': use,
    })
    expect(files['src/use.ts']).toBe(use)
    expect(files['src/again.ts']).toBe(`export { theme } from './all'\n`)
  })

  it('`export *` from the package passes the new name on', () => {
    const { files } = migrateProject({ 'src/ui.ts': `export * from '@pyreon/zero/theme'\n`, 'src/use.ts': `import { theme } from './ui'\nexport const now = () => theme()\n` })
    expect(files['src/use.ts']).toBe(`import { colorMode } from './ui'\nexport const now = () => colorMode()\n`)
  })
})

/** The lines the codemod lists for a file that it leaves as it is. */
function listed(source: string): number[] {
  const { code, byHand } = migrateOne(source)
  expect(code).toBe(source)

  return [...new Set(byHand.map((place) => Number(place.split(':')[1])))]
}

/** The lines where the codemod saw a renamed name go: the ones a place names, or its own. */
function seen(source: string): number[] {
  const { code, byHand } = migrateOne(source)
  expect(code).toBe(source)
  const lines = byHand.flatMap((place) => [...(place.split('Seen in ')[1] ?? place).matchAll(/src\/App\.tsx:(\d+)/g)].map((m) => Number(m[1])))

  return [...new Set(lines)].sort((a, b) => a - b)
}

describe('one-name-per-concept: `null` that came another way', () => {
  it('a computed, a function, a field, a parameter, a list: every comparison is listed', () => {
    const source = `import { useQuery } from '@pyreon/query'
import { computed, first } from './own'
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
const failed = computed(() => q.error())
const get = () => q.error()
const box = { last: q.error() }
let last: Error | null = null
last = q.error()
export const a = failed() !== null
export const b = get() === null
export const c = box.last === null
export const d = null !== last
export const e = (error: Error | null) => error === null
export const f = first([q.error()]) === null
export const g = (error: Error | null) => { switch (error) { case null: return 1; default: return 2 } }
export const h = Object.is(get(), null)
export const i = [null].includes(q.error() as null)
export const j = get() == null || get() === undefined
`
    const { files, byHand } = migrateProject({
      'src/App.tsx': source,
      'src/own.ts': `export declare function computed<T>(fn: () => T): () => T\nexport declare function first<T>(of: T[]): T\n`,
    })
    expect(files['src/App.tsx']).toBe(source)
    expect(byHand.map((p) => p.split(':')[1])).toEqual(['9', '10', '11', '12', '13', '14', '15', '16', '17'])
    expect(byHand[0]).toBe('src/App.tsx:9: `failed()` can be a value that is `undefined` now, not `null`, when there is none: compare with `== null`, or with `undefined`')
  })

  it('no comparison of something that never came from there', () => {
    expect(
      listed(`import { useQuery } from '@pyreon/query'
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
export const a = document.querySelector('a') === null
export const b = (name: string | null) => name === null
export const c = q.data() === null || q.error() == null
`),
    ).toEqual([])
  })

  it('a matcher of a test that gets the value from somewhere else', () => {
    expect(
      listed(`import { useQuery } from '@pyreon/query'
declare const expect: (v: unknown) => { toBeNull(): void; toBe(v: unknown): void }
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
const get = () => q.error()
expect(get()).toBeNull()
expect(get()).toBe(null)
`),
    ).toEqual([5, 6])
  })
})

describe('one-name-per-concept: another unit', () => {
  it('a write, a read, a pattern and a value from somewhere else stay, with the factor', () => {
    const source = `import { type RateLimitConfig, rateLimitMiddleware } from '@pyreon/zero'
declare const conf: Required<RateLimitConfig>
declare const seconds: number
const window = 30
conf.window = 900
conf.window += 5
conf.window++
conf['window'] = 60
export const a = conf.window > 5
export const b = rateLimitMiddleware({ window })
export const c = rateLimitMiddleware({ window: seconds })
export const { window: d } = conf
export const e = rateLimitMiddleware({ get window() { return 5 } })
let f = 0
;({ window: f } = conf)
export { f }
`
    const { code, byHand } = migrateOne(source)
    expect(code).toBe(source)
    expect(byHand).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 15].map((line) => `src/App.tsx:${line}: \`window\` is \`windowMs\` now (was seconds, is milliseconds: multiply by 1000)`))
  })

  it('an object that is built elsewhere says the factor too', () => {
    const { byHand } = migrateOne(`import { rateLimitMiddleware } from '@pyreon/zero'\nconst options = { window: 900 }\nexport const a = rateLimitMiddleware(options)\n`)
    expect(byHand).toEqual(['src/App.tsx:2: `window` of `options` is `windowMs` where it goes (was seconds, is milliseconds: multiply by 1000): rename it here, and what else reads it. Seen in src/App.tsx:3'])
  })
})

describe('one-name-per-concept: CSS names', () => {
  const css = `.a { --stagger-index: 1; --kinetic-delay: 1ms; --kinetic-energy: 2; --pcal-accent: red; }\n`

  it('stay in a project without the package', () => {
    expect(migrateProject({ 'src/a.css': css, 'src/a.ts': `// @pyreon/kinetic-presets\n` }).files['src/a.css']).toBe(css)
  })

  it('only the ones the package has, not everything that starts like them', () => {
    const { files, byHand } = migrateProject({ 'package.json': '{ "dependencies": { "@pyreon/kinetic": "0.59.0" } }', 'src/a.css': css, 'src/a.ts': `export const name = (n: string) => '--kinetic-' + n\n` })
    expect(files['src/a.css']).toBe(`.a { --pyreon-kinetic-index: 1; --pyreon-kinetic-delay: 1ms; --kinetic-energy: 2; --pcal-accent: red; }\n`)
    expect(byHand).toEqual([expect.stringMatching(/^src\/a\.ts:1: `--kinetic-` is put together with something/)])
  })
})

describe('one-name-per-concept: imports TypeScript does not find', () => {
  const form = `import { useForm } from '@pyreon/form'\nconst form = useForm({ initialValues: {}, onSubmit: () => {} })\nexport const a = form.isSubmitting()\n`

  it('stops when a @pyreon package is not installed', () => {
    const run = (): unknown => migrateProject({ 'src/a.ts': form }, ['@pyreon/form'])
    expect(run).toThrow(UpgradeStopped)
    expect(run).toThrow(/`@pyreon\/form` \(.*src\/a\.ts:1\)\. Install the project first/)
  })

  it('names the setting when the package is there but its `exports` are not read', () => {
    const files = { 'tsconfig.json': '{ "compilerOptions": { "module": "esnext", "moduleResolution": "node", "ignoreDeprecations": "6.0" } }', 'src/a.ts': `import { errorFromStatus } from '@pyreon/upload/core'\nexport const a = errorFromStatus\nexport const timeout = 1\n` }
    expect(() => migrateProject(files)).toThrow(/`@pyreon\/upload\/core` \(.*src\/a\.ts:1\)\. The packages are installed, but `moduleResolution`.* Set it to `bundler`/)
    expect(() => migrateProject(files, ['@pyreon/upload'])).toThrow('Install the project first')
    expect(migrateProject({ ...files, 'tsconfig.json': '{}' }).byHand).toEqual([])
  })

  it('lists another one, and still changes what it can prove', () => {
    const { files, byHand } = migrateProject({ 'src/a.ts': `import './a.css'\nimport 'node:fs'\nimport gone from './gone'\nexport { gone }\n${form}` })
    expect(files['src/a.ts']).toContain('form.pending()')
    expect(byHand).toEqual(['src/a.ts:3: `./gone` is not found, so its types are unknown: look here for old names in what comes from it'])
  })

  it('reads `paths` from the config that `references` names, as Vite writes it', () => {
    const { files, byHand } = migrateProject({
      'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
      'tsconfig.app.json': '{ "compilerOptions": { "moduleResolution": "bundler", "module": "esnext", "paths": { "@/*": ["./src/*"] } }, "include": ["src"] }',
      'src/lib/form.ts': `import { useForm } from '@pyreon/form'\nexport const form = useForm({ initialValues: {}, onSubmit: () => {} })\n`,
      'src/page.ts': `import { form } from '@/lib/form'\nexport const a = form.isSubmitting()\n`,
    })
    expect(files['src/page.ts']).toContain('form.pending()')
    expect(byHand).toEqual([])
  })
})

describe('one-name-per-concept: a result that goes into a type of the app', () => {
  const HEAD = `import { useForm, type FormState } from '@pyreon/form'
interface Loose { isSubmitting?: () => boolean; label?: string }
const form = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })
const many = [form]
`

  it.each([
    ['a prop', `const Bar = (props: { form: Loose }) => <b>{props.form.label}</b>\nexport const a = <Bar form={form} />\n`, [6]],
    ['a spread', `const Bar = (props: Loose) => <b>{props.label}</b>\nexport const a = [<Bar {...form} />, { ...form } satisfies Loose]\n`, [6]],
    ['a return', `export function a(): Loose {\n  return form\n}\nexport const b = (): Loose => form\nexport async function c(): Promise<Loose> {\n  return form\n}\n`, [6, 8, 10]],
    ['a class field', `export class Page {\n  form: Loose = form\n  later?: Loose\n  set() { this.later = form }\n}\n`, [6, 8]],
    ['an argument, a variable, a property', `const take = (f: Loose) => f\nexport const a = take(form)\nexport const b: Loose = form\nexport const c: { form: Loose } = { form }\n`, [6, 7, 8]],
    ['a cast', `export const a = form as Loose\n`, [5]],
    ['a list', `export const a: Loose[] = [form]\nexport const b: Loose[] = many\n`, [5, 6]],
    ['a type that takes any name', `export const a: Record<string, unknown> = form\n`, [2, 5]],
  ])('is listed: %s', (_what, source, lines) => {
    expect(seen(HEAD + source)).toEqual(lines)
  })

  it('says what to do', () => {
    expect(migrateOne(`${HEAD}export const a: Loose = form\nexport const b: Record<string, unknown> = form\n`).byHand).toEqual([
      'src/App.tsx:2: `isSubmitting` of `Loose` is `pending` now in what goes into it: rename it here, and what reads it. Seen in src/App.tsx:5',
      'src/App.tsx:6: `form` goes where any name is allowed: look at what reads it there for `isSubmitting`, which is `pending` now, `submitError`, which is `error` now',
    ])
  })

  it('a type that declares no member itself is listed at each place', () => {
    const { byHand } = migrateOne(`import { useFetch } from '@pyreon/hooks'\nconst got = useFetch('/x')\nexport const a: Partial<Record<'isPending', unknown>> = got\n`)
    expect(byHand).toEqual(['src/App.tsx:3: `got` goes where the type says `isPending`: it is `pending` now, so change that type and what reads it'])
  })

  it.each([
    ['the bound of a generic', `export function a<T extends Loose>(x: T) { return x.label }\na(form)\n`],
    ['an object in between', `const holder = { form }\nexport const a: { form: Loose } = holder\n`],
    ['a yield', `export function* a(): Generator<Loose> { yield form }\n`],
    ['a default', `export const a = (x: Loose = form) => x.label\n`],
    ['a function given on', `const make = () => useForm({ initialValues: { a: 1 }, onSubmit: () => {} })\nexport const a: () => Loose = make\n`],
    ['a cast through unknown', `export const a = form as unknown as Loose\n`],
  ])('is listed at the optional member, whatever way it takes: %s', (_what, source) => {
    expect(migrateOne(HEAD + source).byHand).toEqual([
      'src/App.tsx:2: `isSubmitting` is optional here, so TypeScript says nothing: if a result of @pyreon/form goes into this type, it is `pending` now, so change it and what reads it',
    ])
  })

  it('an own type that no result fits is not listed, and neither is one with the name of an option', () => {
    expect(
      listed(`import { useForm } from '@pyreon/form'
import type { createHttp } from '@pyreon/http'
export interface Row { isSubmitting?: string }
export interface Other { isSubmitting?: () => boolean; id: number }
export interface Generic<T> { isSubmitting?: () => boolean; own: T }
export interface Wait { timeout?: number | false }
export const a = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })
export const b = (options: Parameters<typeof createHttp>[0]) => options
`),
    ).toEqual([])
    expect(listed(`import { useForm } from '@pyreon/form'\nexport interface Mine<T> { isSubmitting?: () => boolean; values: T }\nexport const a = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })\n`)).toEqual([2])
  })

  it('is not listed at a place where the old name is not read', () => {
    expect(
      listed(`${HEAD}export const a: FormState<{ a: number }> = form
export const b: { values: () => unknown } = form
export const c: object = form
export const d: unknown = form
export const e = JSON.stringify(form)
export const f = many.map((one) => one)
export type Q = Loose
`),
    ).toEqual([2])
  })
})

describe('one-name-per-concept: places a rename can miss', () => {
  it('comments between arguments that become one object', () => {
    const out = migrated(`import { useEventListener, useIdle } from '@pyreon/hooks'
export const a = useIdle(5 /* ms */, /* more */ { initialState: true /* yes */ })
export const b = useIdle(undefined /* default */, { initialState: true })
export const c = useIdle(
  5, // five
  { initialState: true },
)
useEventListener('click', () => {}, undefined, /* where */ () => document)
`)
    for (const comment of ['/* ms */', '/* more */', '/* yes */', '/* default */', '// five\n', '/* where */']) expect(out).toContain(comment)
    expect(out).toContain('timeoutMs: 5 /* ms */, /* more */ initialState: true')
  })

  it('quoted and computed keys', () => {
    const out = migrated(`import { createHttp } from '@pyreon/http'
import type { FormState } from '@pyreon/form'
export const a = createHttp({ 'timeout': 5, ["headers"]: {} })
export const b = createHttp({ ['timeout']: 5 })
export const c = ({ 'isSubmitting': busy }: FormState<object>) => busy()
`)
    expect(out).toContain("createHttp({ 'timeoutMs': 5, ")
    expect(out).toContain("createHttp({ ['timeoutMs']: 5 })")
    expect(out).toContain("({ 'pending': busy }")
  })

  it('`import()` types are renamed; a mock and `declare module` are listed', () => {
    const { code, byHand } = migrateOne(`import { vi } from './vi'
export type A = import('@pyreon/ui-core').ThemeMode
vi.mock('@pyreon/zero/theme', () => ({ theme: () => 'dark' }))
declare module '@pyreon/zero/theme' { interface Mine { a: 1 } }
declare module '@pyreon/ui-core' { interface ThemeMode { a: 1 } }
`)
    expect(code).toContain("export type A = import('@pyreon/core').ColorMode")
    expect(code).toContain("vi.mock('@pyreon/zero/color-mode', () => ({ theme:")
    expect(byHand).toEqual([
      expect.stringContaining('App.tsx:1: `./vi` is not found'),
      'src/App.tsx:3: `theme` in the mock of @pyreon/zero is `colorMode` now',
      'src/App.tsx:4: `@pyreon/zero/theme` is `@pyreon/zero/color-mode` now: declare the additions for that one',
      'src/App.tsx:5: `ThemeMode` is `ColorMode` of `@pyreon/core` now: declare the additions for that one',
    ])
  })

  it('a function with positional settings that is handed on', () => {
    expect(
      listed(`import * as hooks from '@pyreon/hooks'
import { useIdle } from '@pyreon/hooks'
export const a = useIdle
export const b = hooks.useIdle
export type C = Parameters<typeof useIdle>[0]
export type D = ReturnType<typeof useIdle>
export const e = async () => { const { useIdle: idle } = await import('@pyreon/hooks'); return idle(5) }
`),
    ).toEqual([3, 4, 5, 7])
  })

  it('a name in a string next to the value that has it', () => {
    expect(
      listed(`import type { RequestOptions } from '@pyreon/http'
declare function split(from: object, keys: string[]): void
declare const options: RequestOptions
split(options, ['timeout', 'headers'])
split({ timeout: 5 }, ['timeout'])
console.log('timeout', 5)
`),
    ).toEqual([4])
  })

  it('a value that is a result, or an object of the app with the old name', () => {
    expect(
      seen(`import { useFetch } from '@pyreon/hooks'
const mine = { isPending: () => true }
export const a = (Math.random() > 0.5 ? mine : useFetch('/x')).isPending()
`),
    ).toEqual([3])
  })

  it('milliseconds of a11y and upload; the header text `retryAfter` stays', () => {
    const { code, byHand } = migrateOne(`import { announce } from '@pyreon/a11y'
import { errorFromStatus, useUploader } from '@pyreon/upload'
announce('saved', { clearAfter: 500 })
export const left = useUploader().files().map((f) => f.remaining() ?? f.error()?.retryAfter)
export const e = errorFromStatus(503, { retryAfter: '5' })
`)
    expect(code).toContain("announce('saved', { clearAfterMs: 500 })")
    expect(code).toContain('f.remainingMs() ?? f.error()?.retryAfterMs')
    expect(code).toContain("errorFromStatus(503, { retryAfter: '5' })")
    expect(byHand).toEqual([])
  })
})

describe('one-name-per-concept: packages that have the new names already', () => {
  const HOOKS = `
export interface UseAuthResult<U> { status: () => string; user: () => U | null; error: () => string | undefined }
export declare function useAuth<U = { name: string }>(): UseAuthResult<U>
export declare function useIdle(options?: { timeoutMs?: number }): () => boolean`
  const NEW = `import { useAuth, useIdle, type UseAuthResult } from '@pyreon/hooks'
export class Fake implements Pick<UseAuthResult<string>, 'status'> { status() { return 'signedIn' } }
const user = () => 'a'
export const part: Pick<UseAuthResult<string>, 'user'> = { user }
export const later = useIdle
export const idle = useIdle({ timeoutMs: 1000 })
export const read = useAuth().status
export const mine = (options: any) => options.timeout
`
  const KINETIC = 'export declare const kinetic: unknown'

  const unclear = (place: string, pkg: string, words: string) =>
    expect.stringMatching(new RegExp(`^${place}: \`${pkg}\` is installed as 0\\.60\\.0-rc\\.1, where old and new uses of ${words} look alike, so none was changed\\..*Put the old versions back .*#the-versions-are-raised-already\\), install, then run: ${COMMAND}$`))

  it('changes nothing in an app that is written on 0.60, and says once for each package that it cannot tell', () => {
    const files = { 'package.json': '{"dependencies":{"@pyreon/kinetic":"^0.60.0","@pyreon/hooks":"^0.60.0"}}', 'src/App.tsx': NEW }
    const out = migrateProject(files, [], { '': { '@pyreon/hooks': HOOKS, '@pyreon/kinetic': KINETIC } })
    expect(out.files).toEqual(files)
    expect(out.byHand).toEqual([unclear('src/App.tsx:1', '@pyreon/hooks', '`status`, `user`, `timeout`, `useIdle`')])
  })

  it('does the same for code of 0.59 when the new version is installed: nothing is silent', () => {
    const source = `import { useAuth } from '@pyreon/hooks'\nexport const s = () => useAuth().status === 'signedIn'\n`
    const out = migrateProject({ 'src/a.ts': source }, [], { '': { '@pyreon/hooks': HOOKS } })
    expect(out.files['src/a.ts']).toBe(source)
    expect(out.byHand).toEqual([unclear('src/a.ts:1', '@pyreon/hooks', '`status`')])
  })

  it('says nothing about a new package whose old names the project does not have', () => {
    expect(migrateOne(`export const a = 1\n`).byHand).toEqual([])
    const out = migrateProject({ 'src/a.ts': `import { useThing } from '@pyreon/hooks'\nexport const t = useThing\nexport const isSubmitting = 1\n` }, [], { '': { '@pyreon/hooks': 'export declare const useThing: unknown' } })
    expect(out.byHand).toEqual([])
  })

  it('stops with the way back when the installed version has no such path any more', () => {
    const run = () => migrateProject({ 'src/a.ts': `import { theme } from '@pyreon/zero/theme'\nexport { theme }\n` }, ['@pyreon/zero'], { '': { '@pyreon/zero': 'export {}' } })
    expect(run).toThrow(/`@pyreon\/zero\/theme` .*The installed version is a new one, without that path\. Put the old versions back/)
  })

  it('still migrates the packages that are on 0.59, beside one that is not', () => {
    const { files, byHand } = migrateProject({ 'src/a.ts': NEW, 'src/b.ts': `import { createHttp } from '@pyreon/http'\nexport const http = createHttp({ timeout: 5 })\n` }, [], { '': { '@pyreon/hooks': HOOKS } })
    expect(files['src/b.ts']).toContain('createHttp({ timeoutMs: 5 })')
    expect(byHand).toEqual([unclear('src/a.ts:1', '@pyreon/hooks', '.*')])
  })

  it('renames a style name with the new version too: it means the same there', () => {
    const { files, byHand } = migrateProject({ 'src/a.css': `.a { --stagger-index: 1 }\n`, 'src/a.ts': `import '@pyreon/kinetic'\nexport const name = (part: string) => '--stagger-' + part\n` }, [], { '': { '@pyreon/kinetic': KINETIC } })
    expect(files['src/a.css']).toBe(`.a { --pyreon-kinetic-index: 1 }\n`)
    expect(byHand).toEqual([expect.stringContaining('src/a.ts:2: `--stagger-` is put together')])
  })

  it('goes on when a package.json of the project is no JSON, as in a template', () => {
    const files = { 'templates/app/package.json': '{ "name": "{{name}}", {{#if form}}"dependencies": { "@pyreon/kinetic": "0.59.0" }{{/if}} }', 'templates/app/a.ts': `import { createHttp } from '@pyreon/http'\nexport const http = createHttp({ timeout: 5 })\n` }
    const out = migrateProject({ 'package.json': files['templates/app/package.json'], 'a.css': '.a { --stagger-index: 1 }', ...files })
    expect(out.files['templates/app/a.ts']).toContain('createHttp({ timeoutMs: 5 })')
    expect(out.files['a.css']).toContain('--pyreon-kinetic-index')
  })

  it('tells two installed copies of one package apart', () => {
    const { files, byHand } = migrateProject(
      { 'old/a.ts': `import { useAuth } from '@pyreon/hooks'\nexport const s = useAuth().status\n`, 'new/a.ts': `import { useAuth, type UseAuthResult } from '@pyreon/hooks'\nexport const s = useAuth().status\nexport class Fake implements Pick<UseAuthResult<string>, 'status'> { status() { return 'x' } }\n` },
      [],
      { new: { '@pyreon/hooks': HOOKS } },
    )
    expect(files['old/a.ts']).toContain('useAuth().status()\n')
    expect(files['new/a.ts']).toContain('useAuth().status\n')
    expect(byHand).toEqual([unclear('new/a.ts:1', '@pyreon/hooks', '`status`')])
  })
})
