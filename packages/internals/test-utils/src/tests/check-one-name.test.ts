import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findOldCss, findOldNames, findUnrenamed, publicMembers } from '../../../../../scripts/check-one-name'

/**
 * `scripts/check-one-name.ts` — a public type that calls something by another name than the other packages do. The packages
 * here are written to a temp folder, so the checks do not depend on what the real ones export today.
 */

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** The public members of one package `name` with these source files; `src/index.ts` is its entry. */
function members(name: string, files: Record<string, string>, manifest: Record<string, unknown> = {}) {
  return publicMembers(packageWith(name, files, manifest))
}

function packageWith(name: string, files: Record<string, string>, manifest: Record<string, unknown> = {}): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'one-name-gate-')))
  roots.push(root)
  const dir = join(root, 'packages/fundamentals/it')
  const all = { 'package.json': JSON.stringify({ name, exports: { '.': { bun: './src/index.ts' } }, ...manifest }), ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }

  return root
}

const found = (name: string, source: string): string[] => findOldNames(members(name, { 'src/index.ts': source }), {}).findings.map((f) => f.message.split(':')[0]!)

describe('which names are not the ones the other packages use', () => {
  it.each([
    ['a flag for something on its way', 'export interface Save { isSaving: () => boolean; isLoading(): boolean; busy: boolean }', ['Save.isSaving', 'Save.isLoading', 'Save.busy']],
    ['an error by another name', 'export interface Save { submitError: Signal<unknown>; loadError: () => Error | undefined }', ['Save.submitError', 'Save.loadError']],
    ['an error that is null when there is none', 'export interface Save { error: () => Error | null }', ['Save.error']],
    ['milliseconds without their unit', 'export interface Options { timeout?: number; retryDelay: number | undefined; interval: number; maxAge: number }', ['Options.timeout', 'Options.retryDelay', 'Options.interval', 'Options.maxAge']],
    ['milliseconds as a value or a getter', 'export interface Options { delay?: MaybeAccessor<number>; interval: Signal<number | undefined> }', ['Options.delay', 'Options.interval']],
    ['a quoted name', "export interface Options { 'timeout'?: number; 'data-x': string }", ['Options.timeout']],
    ['letting go', 'export class Client { destroy(): void {} }', ['Client.destroy']],
    ['which item is which', "export interface ListProps<T> { itemKey: keyof T; rowId?: (row: T) => string }", ['ListProps.itemKey', 'ListProps.rowId']],
    ['to text and back', 'export interface Options { serializer: (v: unknown) => string }', ['Options.serializer']],
    ['a cell of its own', 'export type SignalLike<T> = { (): T; set(v: T): void }', ['SignalLike']],
    ['light or dark of its own', "export type Mode = 'light' | 'dark'", ['Mode']],
    ['the options of a function', 'export function watch(what: string, options: { debounce?: number }): void {}', ['watch.debounce']],
    ['a type made of others', 'export type Options = { retries: number } & { delay: number }', ['Options.delay']],
    ['an inline type, by the property it is the type of', 'export interface Chain { stagger: (options: { interval: number }) => { on: { timeout: number } } }', ['Chain.stagger.interval', 'Chain.stagger.on.timeout']],
  ])('%s', (_, source, names) => {
    expect(found('@pyreon/it', source)).toEqual(names.map((n) => `@pyreon/it ${n}`))
  })

  it.each([
    ['the names all packages use', 'export interface Save { pending: () => boolean; error: () => Error | undefined; timeoutMs: number; by: string; dispose(): void }'],
    ['a callback, a test and a word that only ends alike', 'export interface Save { onLoadError: () => void; hasError: () => boolean; showError: () => boolean; focusFirstError: () => boolean }'],
    ['a function that computes a wait', 'export interface Retry { backoff?: ((attempt: number) => number) | undefined }'],
    ['what is not exported', 'interface Save { isSaving: () => boolean }\nexport const save = 1'],
    ['what is private', 'export class Client { private timeout = 1; #delay: number = 1; _interval: number = 1 }'],
  ])('says nothing about %s', (_, source) => {
    expect(found('@pyreon/it', source)).toEqual([])
  })

  it('asks a hook to give its state with a call', () => {
    const source = 'export interface UseThingResult { user: string | undefined; status: () => string; start(): void }'
    expect(found('@pyreon/hooks', source)).toEqual(['@pyreon/hooks UseThingResult.user'])
    expect(found('@pyreon/it', source)).toEqual([])
  })
})

describe('how it reads a package', () => {
  it('follows re-exports, by name, by another name and all at once', () => {
    const all = members('@pyreon/it', {
      'src/index.ts': "export { type A as Renamed } from './a'\nexport * from './b'\nimport type { C } from './c'\nexport type { C }",
      'src/a.ts': 'export interface A { timeout: number }',
      'src/b/index.ts': 'export interface B { timeout: number }',
      'src/c.tsx': 'export interface C { timeout: number }\nexport interface Hidden { timeout: number }',
    })
    expect(findOldNames(all, {}).findings).toEqual([
      { where: 'packages/fundamentals/it/src/a.ts:1', message: '@pyreon/it Renamed.timeout: a number of milliseconds ends in `Ms`' },
      { where: 'packages/fundamentals/it/src/c.tsx:1', message: '@pyreon/it C.timeout: a number of milliseconds ends in `Ms`' },
      { where: 'packages/fundamentals/it/src/b/index.ts:1', message: '@pyreon/it B.timeout: a number of milliseconds ends in `Ms`' },
    ])
  })

  it('reads a type that is not exported when an exported one uses it, here or in another file, and once', () => {
    const all = members('@pyreon/it', {
      'src/index.ts': "import type { Far as Renamed } from './far'\ninterface Base { timeout: number }\ninterface Unused { timeout: number }\nexport interface A extends Base { far: Renamed; self: A }\nexport function make(options: Base): void {}",
      'src/far.ts': 'export interface Far { delay: number; back: Far }',
    })
    expect(findOldNames(all, {}).findings.map((f) => f.message.split(':')[0])).toEqual(['@pyreon/it Base.timeout', '@pyreon/it Renamed.delay'])
  })

  it('reads types, not values', () => {
    const source = "export function wait(options: Options = { timeout: 5 }): void { const timeout = 1 }\nexport const defaults = { timeout: 5 }\nexport interface Options { retries: number }"
    expect(found('@pyreon/it', source)).toEqual([])
  })

  it('reads every entry, and leaves out a private package, a compat layer and what is internal', () => {
    const files = { 'src/index.ts': 'export {}', 'src/sub.ts': 'export interface Sub { timeout: number }' }
    const exports = { '.': { bun: './src/index.ts' }, './sub': { bun: './src/sub.ts' } }
    const count = (name: string, manifest: Record<string, unknown>): number => findOldNames(members(name, files, manifest), {}).findings.length
    expect(count('@pyreon/it', { exports })).toBe(1)
    expect(count('@pyreon/it', { exports, private: true })).toBe(0)
    expect(count('@pyreon/it-compat', { exports })).toBe(0)
    expect(count('@pyreon/it', { exports: { './internal': { bun: './src/sub.ts' } } })).toBe(0)
  })
})

describe('the names that stay', () => {
  const all = (): ReturnType<typeof members> => members('@pyreon/it', { 'src/index.ts': 'export interface A { timeout: number }\nexport interface B { timeout: number }' })

  it('one type of a package, or all of them', () => {
    expect(findOldNames(all(), { '@pyreon/it A.timeout': 'why' }).findings.map((f) => f.message)).toEqual(['@pyreon/it B.timeout: a number of milliseconds ends in `Ms`'])
    expect(findOldNames(all(), { '@pyreon/it *.timeout': 'why' }).findings).toEqual([])
  })

  it('an entry that matches nothing is told, so the list does not outlive its reasons', () => {
    expect(findOldNames(all(), { '@pyreon/it *.timeout': 'why', '@pyreon/it Gone.delay': 'why' }).unused).toEqual(['@pyreon/it Gone.delay'])
  })
})

describe('the list of renamed names', () => {
  const save = (source: string) => findUnrenamed(members('@pyreon/it', { 'src/index.ts': source }), [
    { op: 'member', pkg: '@pyreon/it', owners: ['Save', 'SaveOptions'], from: 'saving', to: 'record.pending' },
    { op: 'export', pkg: '@pyreon/it', from: 'Row', to: 'TableRow' },
  ]).map((f) => f.message)

  it('is silent when every old name is gone and every new one is there', () => {
    expect(save('export interface Save { record: Record }\nexport interface TableRow {}')).toEqual([])
  })

  it('tells an old name that is still there', () => {
    expect(save('export interface Save { saving: 1 }\nexport interface Row {}')).toEqual(['@pyreon/it Save.saving is `record.pending` now', '@pyreon/it Row is `TableRow` now'])
  })

  it('tells a new name that nothing declares', () => {
    expect(save('export interface Save {}')).toEqual([
      '@pyreon/it Save: none declares `record`, but the list renames `saving` to it',
      '@pyreon/it TableRow does not exist, but the list renames `Row` to it',
    ])
  })
})

describe('the renamed CSS properties', () => {
  const changes = [
    { op: 'css', pkg: '@pyreon/it', from: '--old-', to: '--pyreon-it-' },
    { op: 'css', pkg: '@pyreon/it', from: '--step-index', to: '--pyreon-it-index' },
  ] as const
  const css = (files: Record<string, string>): string[] => findOldCss(packageWith('@pyreon/it', files), changes).map((f) => `${f.where} ${f.message}`)

  it('tells an old one in a style sheet and in a string, with its line', () => {
    expect(css({ 'src/index.ts': 'export {}\nconst a = `var(--step-index)`', 'src/ui/a.css': '.a { --old-bg: red }' })).toEqual([
      'packages/fundamentals/it/src/index.ts:2 `--step-index` is `--pyreon-it-index` now',
      'packages/fundamentals/it/src/ui/a.css:1 `--old-` is `--pyreon-it-` now',
    ])
  })

  it('says nothing about another property, or about a test', () => {
    expect(css({ 'src/index.ts': "export const a = ['--step-index-mine', '--my--old-x', '--pyreon-it-index']", 'src/tests/a.ts': "'--step-index'", 'src/a.test.ts': "'--step-index'" })).toEqual([])
  })
})
