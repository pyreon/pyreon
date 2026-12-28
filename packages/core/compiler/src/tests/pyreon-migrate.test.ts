import { describe, expect, it } from 'vitest'
import { detectPyreonPatterns } from '../pyreon-intercept'
import { AUTO_FIXABLE_PYREON_CODES, migratePyreonCode } from '../pyreon-migrate'

/** As the MCP server calls it, for code that can come without its imports. */
const EXCERPT = { isExcerpt: true }
const migrate = (source: string) => migratePyreonCode(source, 'component.tsx', EXCERPT)

describe('migratePyreonCode — mechanical auto-fixes', () => {
  it('signal-write-as-call: `sig(v)` → `sig.set(v)`', () => {
    const r = migrate(`const count = signal(0)\ncount(1)`)
    expect(r.code).toContain('count.set(1)')
    expect(r.code).not.toMatch(/count\(1\)/)
    expect(r.changes).toHaveLength(1)
    expect(r.changes[0]).toMatchObject({ code: 'signal-write-as-call', before: 'count(1)', after: 'count.set(1)' })
  })

  it('signal-write-as-call preserves the argument expression', () => {
    const r = migrate(`const s = signal(0)\ns(a + b * 2)`)
    expect(r.code).toContain('s.set(a + b * 2)')
  })

  it('does NOT touch a zero-arg read `sig()`', () => {
    const r = migrate(`const s = signal(0)\nconst v = s()`)
    expect(r.changes).toHaveLength(0)
    expect(r.code).toContain('const v = s()')
  })

  it('for-with-key: `<For key={k}>` → `<For by={k}>`', () => {
    const r = migrate(`<For each={items} key={(i) => i.id}>{(i) => <li />}</For>`)
    expect(r.code).toContain('by={(i) => i.id}')
    expect(r.code).not.toContain('key={')
    expect(r.changes[0]).toMatchObject({ code: 'for-with-key' })
  })

  it('as-unknown-as-vnodechild: drops the double cast', () => {
    const r = migrate(`const node = (<li /> as unknown as VNodeChild)`)
    expect(r.code).toContain('(<li />)')
    expect(r.code).not.toContain('as unknown')
    expect(r.changes[0]).toMatchObject({ code: 'as-unknown-as-vnodechild' })
  })

  it('applies multiple fixes in one file, top-to-bottom', () => {
    const r = migrate(
      `const s = signal(0)\ns(5)\nconst x = <For each={a} key={k}>{(i) => <li />}</For>`,
    )
    expect(r.code).toContain('s.set(5)')
    expect(r.code).toContain('by={k}')
    expect(r.changes.map((c) => c.code)).toEqual(['signal-write-as-call', 'for-with-key'])
    // reported top-to-bottom (ascending line)
    expect(r.changes[0]!.line).toBeLessThanOrEqual(r.changes[1]!.line)
  })

  it('is idempotent — running twice is stable', () => {
    const once = migrate(`const s = signal(0)\ns(1)\n<For each={a} key={k}>{(i) => <li />}</For>`)
    const twice = migrate(once.code)
    expect(twice.code).toBe(once.code)
    expect(twice.changes).toHaveLength(0)
  })

  it('round-trip: the migrated code no longer flags any auto-fixable footgun', () => {
    const src = `const s = signal(0)\ns(1)\nconst n = (<li /> as unknown as VNodeChild)\n<For each={a} key={k}>{(i) => <li />}</For>`
    // before: at least one auto-fixable footgun present
    expect(detectPyreonPatterns(src, 'a.tsx', EXCERPT).some((d) => AUTO_FIXABLE_PYREON_CODES.has(d.code))).toBe(true)
    const { code } = migrate(src)
    // after: none remain
    expect(detectPyreonPatterns(code, 'a.tsx', EXCERPT).some((d) => AUTO_FIXABLE_PYREON_CODES.has(d.code))).toBe(false)
  })

  it('reports non-fixable footguns in `remaining`, not `changes`', () => {
    const r = migrate(`function C(props) {\n  const { title } = props\n  return <div>{title}</div>\n}`)
    expect(r.changes).toHaveLength(0)
    expect(r.remaining.some((x) => x.code === 'props-destructured-body')).toBe(true)
  })

  it('leaves clean code untouched', () => {
    const src = `const s = signal(0)\nconst v = s()\ns.set(5)\n<For each={a} by={k}>{(i) => <li />}</For>`
    const r = migrate(src)
    expect(r.code).toBe(src)
    expect(r.changes).toHaveLength(0)
  })

  it('does not mangle unrelated code', () => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\nfunction f() { return s() + 1 }\ns(2)`
    const r = migrate(src)
    expect(r.code).toContain(`import { signal } from '@pyreon/reactivity'`)
    expect(r.code).toContain('return s() + 1')
    expect(r.code).toContain('s.set(2)')
  })
})

describe('migratePyreonCode — whose name it is', () => {
  const file = (source: string) => migratePyreonCode(source, 'src/view.tsx')
  const list = (key: string) => `export const View = (p) => p.groups.map((group) => <For each={group.items} ${key}>{(item) => <li>{item.name}</li>}</For>)`
  const button = (call: string) => `export const View = () => <button onClick={() => ${call}}>x</button>`
  const tone = (value = "signal('red')") => `const tone = ${value}\n${button("tone('blue')")}`
  const BY_ID = 'key={(item) => item.id}'
  const CAST = 'export const child = (x) => x as unknown as VNodeChild'

  it.each([
    ['the For of another package', `import { For } from '@chakra-ui/react'\n${list(BY_ID)}`, 'for-with-key'],
    ['the For of a compat layer', `import { For } from '@pyreon/solid-compat'\n${list(BY_ID)}`, 'for-with-key'],
    ['the For of a folder with such a name', `import { For } from './vendor/@pyreon/core'\n${list(BY_ID)}`, 'for-with-key'],
    ['a For that another file passes on', `import { For } from './ui'\n${list(BY_ID)}`, 'for-with-key'],
    ['a For out of a namespace', `import * as ui from '@pyreon/core'\nconst { For } = ui\n${list(BY_ID)}`, 'for-with-key'],
    ['a For of the file', `function For(props) { return props.each.map(props.children) }\n${list(BY_ID)}`, 'for-with-key'],
    ['a For that is a parameter', `import { For } from '@pyreon/core'\nexport const list = (For, items) => <For each={items} ${BY_ID}>{(item) => <li />}</For>`, 'for-with-key'],
    ['something else that Pyreon exports', `import { Show as For } from '@pyreon/core'\n${list(BY_ID)}`, 'for-with-key'],
    ['a For that nobody declares', list(BY_ID), 'for-with-key'],
    ['the signal of a file next to it', `import { signal } from './chart'\n${tone()}`, 'signal-write-as-call'],
    ['the signal of another package', `import { signal } from 'alien-signals'\n${tone()}`, 'signal-write-as-call'],
    ['a signal of the file', `const signal = (first) => (next) => console.log(first, next)\n${tone()}`, 'signal-write-as-call'],
    ['a signal that nobody declares', tone(), 'signal-write-as-call'],
    ['the computed of Vue', `import { computed } from 'vue'\n${tone('computed(() => paint)')}`, 'signal-write-as-call'],
    ['the VNodeChild of Vue', `import type { VNodeChild } from 'vue'\n${CAST}`, 'as-unknown-as-vnodechild'],
    ['a VNodeChild that nobody declares', CAST, 'as-unknown-as-vnodechild'],
  ])('reports %s, and leaves it', (_, source, code) => {
    const { code: after, changes, remaining } = file(source)
    expect(after).toBe(source)
    expect(changes).toEqual([])
    expect(remaining.map((one) => one.code)).toEqual([code])
    expect(detectPyreonPatterns(source, 'src/view.tsx').map((d) => d.fixable)).toEqual([false])
  })

  it.each([
    ['For', list(BY_ID), 'for-with-key'],
    ['signal', tone(), 'signal-write-as-call'],
    ['VNodeChild', CAST, 'as-unknown-as-vnodechild'],
  ])('repairs %s in an excerpt, whose imports can be missing', (name, source, code) => {
    expect(migrate(source).changes.map((one) => one.code)).toEqual([code])
    expect(detectPyreonPatterns(source, 'src/view.tsx', EXCERPT).map((d) => d.fixable)).toEqual([true])
    // What it does say counts there too.
    const foreign = `import { ${name} } from 'somewhere'\n${source}`
    expect(migrate(foreign).code).toBe(foreign)
  })

  it('repairs what the file imports from Pyreon', () => {
    const source = `import { For, type VNodeChild } from '@pyreon/core'\nimport { signal } from '@pyreon/reactivity'\n${tone()}\n${list(BY_ID).replace('View', 'List')}\n${CAST}`
    const { code, changes, remaining } = file(source)
    expect(code).toBe(
      source.replace("tone('blue')", "tone.set('blue')").replace('key={', 'by={').replace(' as unknown as VNodeChild', ''),
    )
    expect(changes.map(({ line, before, after }) => ({ line, before, after }))).toEqual([
      { line: 4, before: "tone('blue')", after: "tone.set('blue')" },
      { line: 5, before: 'key', after: 'by' },
      { line: 6, before: 'x as unknown as VNodeChild', after: 'x' },
    ])
    expect(remaining).toEqual([])
  })

  it.each([
    ['a parameter', "const paint = (tone) => tone('blue')"],
    ['a variable of a function', "function paint(f) { const tone = f; tone('blue') }"],
    ['a `var` of a block', "function paint(f) { if (f) { var tone = f } tone('blue') }"],
    ['a loop variable', "for (const tone of list) tone('blue')"],
    ['a function', "function paint() { function tone() {} tone('blue') }"],
    ['a caught value', "try { load() } catch (tone) { tone('blue') }"],
    ['an enum', "function paint() { enum tone { a } tone('blue') }"],
    ['a constant of another clause of a `switch`', "function paint(p) { switch (p.a) { case 1: const tone = p.b; break; default: tone('blue') } }"],
    ['a function of a later clause of a `switch`', "function paint(p) { switch (p.a) { case 1: tone('blue'); break; default: function tone() {} } }"],
    ['a function expression', "const paint = function tone(next) { if (next) tone('blue') }"],
    ['a class expression', "const Paint = class tone { static again() { tone('blue') } }"],
    ['an import of a namespace', "namespace Paint { import tone = Colours.tone; tone('blue') }"],
    ['a namespace', "namespace Paint { namespace tone { export const a = 1 } tone('blue') }"],
    ['a `var` in a block of a namespace', "namespace Paint { { var tone = f } tone('blue') }"],
  ])('has nothing to say about a call to %s with the name of a signal', (_, other) => {
    const source = `import { signal } from '@pyreon/reactivity'\nexport const tone = signal('red')\n${other}\n`
    expect(migratePyreonCode(source, 'src/tone.ts')).toEqual({ code: source, changes: [], remaining: [] })
  })

  it('goes by the binding that is in scope, not by its name', () => {
    const source = `import { signal } from '@pyreon/reactivity'
export const One = () => { const tone = signal('red'); return <button onClick={() => tone('blue')}>{tone()}</button> }
export const Two = (props) => { const paint = (tone) => tone('blue'); return <button onClick={() => paint(props.tone)}>x</button> }`
    expect(file(source).code).toBe(source.replace("onClick={() => tone('blue')}", "onClick={() => tone.set('blue')}"))
  })

  it.each([
    ['a `let` of a block', "function paint(f) { { let tone = f } tone('blue') }"],
    ['a `var` of a function', "function paint(f) { function old() { var tone = f } tone('blue') }"],
    ['a `var` of a namespace', "namespace Paint { namespace Old { var tone = f } tone('blue') }"],
  ])('is not misled by %s beside the call', (_, use) => {
    const source = `import { signal } from '@pyreon/reactivity'\nexport const tone = signal('red')\n${use}\n`
    expect(migratePyreonCode(source, 'src/tone.ts').code).toBe(source.replace("tone('blue')", "tone.set('blue')"))
  })

  it.each([
    ['a type alias', 'type VNodeChild = string\n'],
    ['an interface below', '', '\ninterface VNodeChild { a: string }'],
    ['a class', 'class VNodeChild {}\n'],
    ['an enum', 'enum VNodeChild { a }\n'],
    ['an import', "import type { VNodeChild } from 'vue'\n"],
    ['a default import', "import VNodeChild from 'vue'\n"],
    ['an alias of an import', 'import VNodeChild = Vue.VNodeChild\n'],
    ['a type of a namespace', 'namespace Own { type VNodeChild = string; ', ' }'],
  ])('in an excerpt, a VNodeChild is not Pyreon’s when it is %s', (_, before, after = '') => {
    const source = `${before}${CAST}${after}`
    expect(migrate(source).code).toBe(source)
  })

  it.each([
    'export function child<VNodeChild>(x: unknown) { return x as unknown as VNodeChild }',
    'export class Child<VNodeChild> { of(x: unknown) { return x as unknown as VNodeChild } }',
    'export const child = <VNodeChild,>(x: unknown) => x as unknown as VNodeChild',
    'export function child(x: unknown) { type VNodeChild = string; return x as unknown as VNodeChild }',
  ])('leaves a cast to a type that hides the import: %s', (use) => {
    const source = `import type { VNodeChild } from '@pyreon/core'\n${use}`
    expect(file(source).code).toBe(source)
  })

  it.each([
    'export const child = (VNodeChild: unknown) => VNodeChild as unknown as VNodeChild',
    'export function child(x: unknown) { const VNodeChild = x; return VNodeChild as unknown as VNodeChild }',
    'export const child = (x: unknown) => { { type VNodeChild = string } return x as unknown as VNodeChild }',
  ])('a value, or a type of another block, hides no type: %s', (use) => {
    const source = `import type { VNodeChild } from '@pyreon/core'\n${use}`
    expect(file(source).code).toBe(source.replace(' as unknown as VNodeChild', ''))
  })

  it('knows a `var` in a block of the file', () => {
    const source = `if (old) { var For = OldList }\n${list(BY_ID)}`
    expect(migrate(source).code).toBe(source)
  })

  it('leaves a line alone that a comment silences', () => {
    const source = `import type { VNodeChild } from '@pyreon/core'
// pyreon-lint-ignore as-unknown-as-vnodechild
export const child = (x) => x as unknown as VNodeChild`
    expect(file(source)).toEqual({ code: source, changes: [], remaining: [] })
  })
})

describe('migratePyreonCode — only a change that keeps the rest', () => {
  const signals = (use: string) =>
    `import { computed, signal } from '@pyreon/reactivity'\nconst count = signal(0)\nconst double = computed(() => count() * 2)\nlet late = signal(0)\n${use}`

  it.each([
    ['a function, which means `update`', 'count((n) => n + 1)'],
    [
      'a function behind a type',
      'count(((n) => n + 1) as Update)\ncount(((n) => n + 1) satisfies Update)\ncount(((n) => n + 1)!)\ncount(<Update>((n) => n + 1))',
    ],
    ['a function of a condition', 'count(up ? (n) => n + 1 : 0)\ncount(up ? 0 : (n) => n + 1)'],
    [
      'a function behind an operator',
      'count(up && ((n) => n + 1))\ncount(given || ((n) => n + 1))\ncount(given ?? ((n) => n + 1))\ncount((up && ((n) => n + 1)) || 0)\ncount((log(), (n) => n))',
    ],
    [
      'a function by its name',
      'const inc = (n) => n + 1\nfunction dec(n) { return n - 1 }\nclass Step {}\nconst alias = inc\ncount(inc)\ncount(dec)\ncount(Step)\ncount(inc as Update)\ncount(ready ? inc : 0)\ncount(alias)',
    ],
    ['a name of another file, which can be a function', "import { inc } from './inc'\nimport own from './own'\ncount(inc)\ncount(own)\ncount(global)"],
    [
      'a value with a function in its type',
      'const one = (next: number | ((n: number) => number)) => { count(next) }\nconst two = (next: () => number) => { count(next) }\nconst three = (next: typeof log) => { count(next) }',
    ],
    [
      'a value whose type has a name, which can be a function',
      'const one = (next: Update) => { count(next) }\nconst two = () => { const next: Update<number> = given; count(next) }',
    ],
    [
      'a value with a function as its default',
      'const one = (next = (n) => n) => { count(next) }\nconst two = ({ next = (n) => n }) => { count(next) }\nconst three = () => { const [next = (n) => n] = given; count(next) }',
    ],
    [
      'a variable that can get another value',
      'const one = () => { let next = 5; next = given; count(next) }\nconst two = () => { var next; count(next) }\nconst three = () => { let { next } = given; count(next) }',
    ],
    ['a second argument', 'count(1, 2)'],
    ['a spread', 'count(...values)'],
    ['a result that is used', 'const now = count(5)\nif (count(6)) log()\nlog(count(7))\nexport const read = () => count(8)\ncount(9) || log()\ntotal = count(10)\ncount(11) ? log() : stop()'],
    ['a call that may not happen', 'count?.(5)'],
    ['a computed, which has no `set`', 'double(4)'],
  ])('reports %s and leaves it', (_, use) => {
    const source = signals(use)
    const { code, remaining } = migratePyreonCode(source, 'src/count.ts')
    expect(code).toBe(source)
    expect(remaining).toHaveLength(use.match(/\b(?:count|double)(?:\?\.)?\(/g)!.length)
    expect(new Set(remaining.map((one) => one.code))).toEqual(new Set(['signal-write-as-call']))
  })

  it('says that a computed has no `set`, and what to do', () => {
    const [found] = migratePyreonCode(signals('double(4)'), 'src/count.ts').remaining
    expect(found?.message).toContain('`double` is a computed')
    expect(detectPyreonPatterns(signals('double(4)'), 'src/count.ts')[0]).toMatchObject({ suggested: 'double()', fixable: false })
  })

  it.each(['src/count.ts', 'src/count.mts', 'src/count.cts'])('reads %s as TypeScript without JSX', (file) => {
    const source = signals('const first = <T>(list: T[]) => list[0]\ncount(<number>5)')
    expect(migratePyreonCode(source, file).code).toBe(source.replace('count(<', 'count.set(<'))
  })

  it('leaves a call whose value a prop can use', () => {
    const source = `import { signal } from '@pyreon/reactivity'\nconst count = signal(0)\nexport const View = () => <Box render={() => count(1)} />`
    expect(migratePyreonCode(source, 'a.tsx').code).toBe(source)
  })

  it('repairs what stands inside of another repair', () => {
    const source = `import { For, type VNodeChild } from '@pyreon/core'\nexport const rows = (<For each={list} key={(item) => item.id}>{(item) => <li />}</For>) as unknown as VNodeChild`
    const { code, changes } = migratePyreonCode(source, 'a.tsx')
    expect(code).toBe(source.replace('key=', 'by=').replace(' as unknown as VNodeChild', ''))
    expect(changes.map((one) => one.code)).toEqual(['as-unknown-as-vnodechild', 'for-with-key'])
  })

  it.each([
    ['on(ready && count(1))', 'a value of a call'],
    ['late(1)', 'a `let`, which can hold something else later'],
  ])('leaves `%s`: %s', (use) => {
    expect(migratePyreonCode(signals(use), 'src/count.ts').code).toBe(signals(use))
  })

  it.each([
    'const change = (next) => { count(next) }',
    'const change = (next: number) => { count(next) }',
    'const change = ({ next }) => { count(next) }',
    'const change = () => { const next = 5; count(next) }',
    "const change = () => { let next: number | string = 5; next = '6'; count(next) }",
    'const change = (next = 5) => { count(next) }',
    'const set = ({ next }: { next: number }) => { count(next) }',
    'const all = list.map<number>((next) => { count(next); return next })',
    'const set: Update = ({ next }: { next: number }) => { count(next) }',
    'const set = ({ next = 5 }: { next?: number | undefined }) => { count(next) }',
    'const all: number[] = list.map((next) => { count(next); return next })',
    'const Page: Page = () => { const set = (next) => { count(next) }; return set }',
    'const Page: Page = () => { function set(next) { count(next) } return set }',
    'const Page: Page = () => { list.forEach((next) => { count(next) }) }',
    'const Page: Page = () => <Field onPick={(next) => { count(next) }} />',
    'const Page: Page = () => class { set(next) { count(next) } }',
    'const run: Run = () => { try { given() } catch (error) { count(error) } }',
    'const change = ({ next, by = (n) => n }) => { count(next) }',
    'const change = () => { const { next } = given; count(next) }',
    'const change = () => { try { log() } catch (error) { count(error) } }',
    'const change = () => { for (const next of values) count(next) }',
    'const a = b, b = a\nconst change = () => { count(a) }',
    'count(undefined)',
    'count(NaN)',
    'const change = (e) => { count(e.target.value) }',
    'effect(() => void count(1))',
  ])('repairs `%s`, where nothing says that the value is a function', (use) => {
    expect(migratePyreonCode(signals(use), 'src/count.tsx').code).toBe(signals(use.replace('count(', 'count.set(')))
  })

  it.each([
    'const set: Dispatch<SetStateAction<number>> = (next) => { count(next) }',
    'const set: (next: number) => void = (next) => { count(next) }',
    'const set = ((next) => { count(next) }) as Update',
    'const set = ((next) => { count(next) }) satisfies Update',
    'const api: Api = { set(next) { count(next) } }',
    'const api: Api = { on: [(next) => { count(next) }] }',
    'const set: Update = useCallback((next) => { count(next) }, [])',
    'const make = (): Update => (next) => { count(next) }',
    'function make(): Update { if (up) return function (next) { count(next) } }',
    'const run = (set: Update = (next) => { count(next) }) => set',
    'class Store { set: Update = (next) => { count(next) } }',
    'const set: Update = ({ next }) => { count(next) }',
    'const set = ({ next }: Props) => { count(next) }',
    'const set = ({ next = 5 }: Props) => { count(next) }',
    'const set = ({ next }: Props = {}) => { count(next) }',
    'const set = ({ next }: { next: () => void }) => { count(next) }',
    'const set = ({ next }: { next(): void }) => { count(next) }',
    'const set = useCallback<Setter>((next) => { count(next) }, [])',
    'const set = useCallback<(next: number) => void>((next) => { count(next) }, [])',
    'const Api = createContext<Api>({ set(next) { count(next) } })',
    'const store = new Store<number, Setter>((next) => { count(next) })',
    'const set = (next: { (): void }) => { count(next) }',
    'const set = (next: { new (): object }) => { count(next) }',
    'const set = (next: new () => object) => { count(next) }',
    'const set = (next: { [name: string]: number }) => { count(next) }',
    'const set = ({ next = (n) => n }: { next: number }) => { count(next) }',
    "const set = ({ next }: import('./props').Props) => { count(next) }",
    'const set = () => { const { next }: Props = given; count(next) }',
  ])('leaves `%s`, where the type of the value has a name or a function', (use) => {
    expect(migratePyreonCode(signals(use), 'src/count.tsx').code).toBe(signals(use))
  })

  it('looks at each value once, also in a chain', () => {
    for (const length of [14, 18, 20, 200]) {
      const chain = Array.from({ length }, (_, i) => `const a${i + 1} = a${i} ?? a${i}`).join('\n')
      const start = performance.now()
      const { code } = migratePyreonCode(signals(`const a0 = 1\n${chain}\ncount(a${length})`), 'src/count.ts')
      expect(code).toContain(`count.set(a${length})`)
      expect(performance.now() - start, `${length} constants`).toBeLessThan(1500)
    }
  })

  it('takes a name that an excerpt leaves out for a value', () => {
    expect(migrate(signals('count(next)')).code).toBe(signals('count.set(next)'))
    expect(migrate(signals("import { next } from './next'\ncount(next)")).changes).toEqual([])
  })

  it.each(['count(1)', ';(count(1))', 'ready && count(1)', 'ready || count(1)', 'ready ?? count(1)', 'ready ? count(1) : count(2)', 'count(1 as number)', 'count(ready ? 1 : 2)'])(
    'repairs `%s`, whose result nobody reads',
    (use) => {
      expect(migratePyreonCode(signals(use), 'src/count.ts').code).toBe(signals(use.replace(/count\((?=\d|ready)/g, 'count.set(')))
    },
  )

  const row = (attributes: string, before = '') =>
    `import { For } from '@pyreon/core'\n${before}export const View = (p) => p.groups.map((group) => <For each={group.items} ${attributes}>{(item) => <li>{item.name}</li>}</For>)`

  it('leaves the key of the `<For>` itself in a list, and names a `by` for the rows', () => {
    const source = row('key={group.id}')
    expect(migratePyreonCode(source, 'a.tsx').code).toBe(source)
    const [found] = detectPyreonPatterns(source, 'a.tsx')
    expect(found).toMatchObject({ code: 'for-with-key', suggested: 'by={(item) => item.id}', fixable: false })
  })

  it('has nothing to say about a key beside a `by`', () => {
    expect(detectPyreonPatterns(row('key={group.id} by={(item) => item.id}'), 'a.tsx')).toEqual([])
  })

  it.each([
    ['const byId = (item) => item.id\n', 'key={byId}'],
    ['function byId(item) { return item.id }\n', 'key={byId}'],
    ['', 'key={(function (item) { return item.id }) as KeyOf}'],
  ])('renames a key that is a function: %s%s', (before, attribute) => {
    const source = row(attribute, before)
    expect(migratePyreonCode(source, 'a.tsx').code).toBe(source.replace('key={', 'by={'))
  })

  it.each([
    ['const byId = 5\n', 'key={byId}'],
    ["import { byId } from './keys'\n", 'key={byId}'],
    ['', 'key={byId}'],
    ['', 'key="rows"'],
  ])('leaves a key that the file does not show to be a function: %s%s', (before, attribute) => {
    const source = row(attribute, before)
    expect(migratePyreonCode(source, 'a.tsx').code).toBe(source)
  })
})
