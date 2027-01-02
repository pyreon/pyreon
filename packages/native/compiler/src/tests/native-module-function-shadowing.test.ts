// A call keeps its call natively only when the callee resolves to a module-level FUNCTION in that scope (a helper, a
// view helper, a closure const — this file's or an imported sibling's). The innermost binding of the name shadows it,
// exactly as in TypeScript (scope-resolve.ts): a signal or computed read (`label()` → the property `label`), a
// destructured prop, a const, a name an inlined hook destructures, or a local function (which is then the one called).
// A prop read as `props.label` binds nothing: a function, a constant or shared state of the module with that name is read
// beside it, through an alias where the native member hides it. The full table, with every scope kind and its exact emit, is in
// native-cross-file-compat.test.ts.
//
// Before, the module set was never narrowed per component: with `const label = (): string => 'x'` at module scope and
// `const label = signal('a')` in the component, Swift emitted `label()` (swiftc: "refers to instance method rather than
// let") with no warning, and Kotlin COMPILED `label()` as a call of the top-level lambda — the wrong value, never
// updating. The same held for a `function` helper shadowed by a computed.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-fn-shadowing-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

function compile(files: Record<string, string>, entry: string): Record<'swift' | 'kotlin', { entry: string; all: string[] }> {
  const dir = join(root, `p${seq++}`)
  mkdirSync(dir, { recursive: true })
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t)
  const compiledModules = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => join(dir, n))
  const out = {} as Record<'swift' | 'kotlin', { entry: string; all: string[] }>
  for (const target of ['swift', 'kotlin'] as const) {
    const all = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => transform(files[n]!, { target, filename: join(dir, n), compiledModules }))
    for (const r of all) expect(r.warnings, target).toEqual([])
    out[target] = { entry: all[Object.keys(files).filter((n) => n.endsWith('.tsx')).indexOf(entry)]!.code, all: all.map((r) => r.code) }
  }
  const s = validateSwiftFilesWithStubs(out.swift.all)
  expect(s.ok, s.error).toBe(true)
  const k = validateKotlinFiles(out.kotlin.all)
  expect(k.ok, k.error).toBe(true)

  return out
}

const MODULE = `const label = (): string => 'x'
function stamp(): string {
  return 'm'
}
`

describe('a module function shadowed by a binding of the component', () => {
  it('a signal and a computed shadow a closure const and a function helper: read as state on both targets', () => {
    const out = compile(
      {
        'App.tsx': `import { computed, signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
${MODULE}
export function App() {
  const label = signal('a')
  const stamp = computed(() => label() + '!')
  return <Stack><Text>{label()}</Text><Text>{stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      expect(out[target].entry, target).not.toMatch(/Text\([^\n]*(label|stamp)\(\)/)
      expect(out[target].entry, target).toMatch(/Text\(.*\blabel\b/)
    }
  })

  it('a name an inlined hook destructures shadows a module function', () => {
    const out = compile(
      {
        'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
${MODULE}
function useLabel() {
  const label = signal('h')
  return { label }
}
export function App() {
  const { label } = useLabel()
  return <Stack><Text>{label() + stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      expect(out[target].entry, target).not.toContain('label()')
      expect(out[target].entry, target).toContain('stamp()')
    }
  })

  it('a local function of the same name is the one called', () => {
    const out = compile(
      {
        'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
${MODULE}
export function App() {
  function label(): string {
    return 'local'
  }
  return <Stack><Text>{label() + stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry, target).toContain('label() + stamp()')
  })

  it("an imported sibling's closure const shadowed by a local signal (cross-file)", () => {
    const out = compile(
      {
        'Util.tsx': `export const label = (): string => 'x'\n`,
        'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { label } from './Util'
export function Other() {
  return <Text>{label()}</Text>
}
export function App() {
  const label = signal('a')
  return <Stack><Text>{label()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      // `Other` calls the imported closure; `App` reads its own signal.
      expect(out[target].entry.match(/label\(\)/g), target).toHaveLength(1)
    }
  })
})

describe('a module value beside a prop of its name, which `props.<name>` reads', () => {
  const HEAD = `import { computed, signal } from '@pyreon/reactivity'\nimport { Press, Stack, Text } from '@pyreon/primitives'\n`

  it('a constant, in the text, a computed and a handler', () => {
    const out = compile(
      {
        'App.tsx': `${HEAD}const category = 'module'
export function Card(props: { category: string }) {
  const both = computed(() => category + props.category)
  const say = () => { console.log(category, props.category) }
  return <Press onPress={say}><Text>{category} {props.category} {both()}</Text></Press>
}
export function App() { return <Card category="prop" /> }
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('Text(verbatim: "\\(__pyreonFn_category) \\(category) \\(both)")')
    expect(out.kotlin.entry).toContain('Text(text = "${__pyreonFn_category} ${category} ${both}")')
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry.match(/\b__pyreonFn_category\b/g), target).toHaveLength(4)
  })

  it('a constant and a function of another file, the function passed on and called', () => {
    const out = compile(
      {
        'unit.tsx': `export const unit = 'kg'\nexport const plus = (n: number): number => n + 1\n`,
        'App.tsx': `${HEAD}import { plus, unit } from './unit'
export function Weight(props: { unit: string; plus: number }) {
  const all = [1, 2].map(plus)
  return <Text>{unit}{props.unit}{all.length}{props.plus}{plus(1)}</Text>
}
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('[1, 2].map(__pyreonFn_plus)')
    expect(out.swift.entry).toContain('\\(__pyreonFn_unit)\\(unit)\\(all.count)\\(plus)\\(__pyreonFn_plus(1))')
    expect(out.kotlin.entry).toContain('listOf(1L, 2L).map(__pyreonFn_plus)')
    expect(out.kotlin.entry).toContain('${__pyreonFn_unit}${unit}${all.length}${plus}')
  })

  it('a constant beside a callback parameter of its name', () => {
    const out = compile(
      {
        'App.tsx': `${HEAD}const shown = 'yes'
export function Line(props: { shown: boolean }) {
  const words = ['a', 'b'].map((shown) => shown + '!')
  return <Text>{words.join('')}{props.shown ? shown : 'no'}</Text>
}
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('.map({ shown in shown + "!" })')
    expect(out.swift.entry).toContain('shown ? __pyreonFn_shown : "no"')
    expect(out.kotlin.entry).toContain('.map({ shown -> shown + "!" })')
    expect(out.kotlin.entry).toContain('if (shown) __pyreonFn_shown else "no"')
  })

  it('a `let`, which is read each time', () => {
    const out = compile(
      {
        'App.tsx': `${HEAD}let total = 0
const add = (n: number): number => { total = total + n; return total }
export function Sum(props: { total: number }) { return <Text>{add(1)}{total}{props.total}</Text> }
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('private var __pyreonFn_total: Int { get { total } set(pyreonValue) { total = pyreonValue } }')
    expect(out.kotlin.entry).toContain('private var __pyreonFn_total\n  get() = total\n  set(pyreonValue) { total = pyreonValue }')
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry, target).toMatch(/__pyreonFn_total[)}].*\btotal[)}]/)
  })

  it('a `let` that a handler writes', () => {
    const out = compile(
      {
        'App.tsx': `${HEAD}let total = 0
export function Sum(props: { total: number }) { return <Press onPress={() => { total = total + props.total; console.log(total) }}><Text>{props.total}</Text></Press> }
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry, target).toMatch(/__pyreonFn_total = .*__pyreonFn_total\b.*\btotal\b/)
  })

  it('a constant of another type than the prop has its own type', () => {
    const out = compile(
      {
        'App.tsx': `import { Show } from '@pyreon/core'
${HEAD}interface User { name: string }
const rate = 0.5
const price = 1.5 * 2
const user: User | null = null
const word = 'w'
export function Half(props: { rate: number }) { const all = computed(() => rate * 2 + props.rate); return <Text>{all()}</Text> }
export function Price(props: { price: number }) { return <Text>{price} {props.price}</Text> }
export function Who(props: { user: User }) { return <Show when={user}><Text>{props.user.name}</Text></Show> }
export function Word(props: { word: number }) { const last = signal(word); return <Press onPress={() => last.set(word + 1)}><Text>{last()}{props.word}</Text></Press> }
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('private var all: Double')
    for (const target of ['swift', 'kotlin'] as const) {
      const { entry } = out[target]
      expect(entry, target).toContain('pyreonNumberString(__pyreonFn_price)')
      expect(entry, target).toMatch(target === 'swift' ? /if __pyreonFn_user != nil|if let \w+ = __pyreonFn_user/ : /__pyreonFn_user != null/)
      expect(entry, target).toContain(target === 'swift' ? '__pyreonFn_word + String(1)' : '__pyreonFn_word + (1L).toString()')
    }
  })

  it('a list and a condition, given to an element by name', () => {
    const out = compile(
      {
        'App.tsx': `import { For, Show } from '@pyreon/core'
${HEAD}const items = ['a', 'b']
const wide = true
const shown = signal(false)
export function List(props: { items: string[]; wide: boolean }) {
  return (
    <Stack>
      <For each={items} by={(i) => i}>{(i) => <Text>{i}</Text>}</For>
      <For each={props.items} by={(i) => i}>{(i) => <Text>{i}</Text>}</For>
      <Show when={wide}><Text>{props.wide ? 'a' : 'b'}</Text></Show>
      <Show when={shown}><Text>shown</Text></Show>
    </Stack>
  )
}
export function App() { return <Press onPress={() => shown.set(true)}><List items={['c']} wide={false} /></Press> }
`,
      },
      'App.tsx',
    )
    expect(out.swift.entry).toContain('ForEach(__pyreonFn_items, id: \\.self)')
    expect(out.swift.entry).toContain('ForEach(items, id: \\.self)')
    expect(out.swift.entry).toContain('if __pyreonFn_wide {')
    expect(out.swift.entry).toMatch(/if PyreonModuleState_\w+\.shared\.shown \{/)
    expect(out.kotlin.entry).toContain('items(__pyreonFn_items, key = { it })')
    expect(out.kotlin.entry).toContain('items(items, key = { it })')
    expect(out.kotlin.entry).toContain('if (__pyreonFn_wide) {')
    expect(out.kotlin.entry).toMatch(/if \(PyreonModuleState_\w+\.shown\) \{/)
  })

  it('shared state, read and written', () => {
    const out = compile(
      {
        'App.tsx': `${HEAD}const count = signal(1)
export function Step(props: { count: number }) { return <Press onPress={() => count.set(count() + props.count)}><Text>{count()} {props.count}</Text></Press> }
export function Named({ count }: { count: number }) { return <Text>{count}</Text> }
export function App() { return <Stack><Step count={5} /><Named count={2} /><Text>{count()}</Text></Stack> }
`,
      },
      'App.tsx',
    )
    const shared = { swift: /PyreonModuleState_\w+\.shared\.count\b/g, kotlin: /PyreonModuleState_\w+\.count\b/g }
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry.match(shared[target]), target).toHaveLength(4)
    expect(out.swift.entry).toMatch(/struct Named: View \{[^}]*Text\(verbatim: "\\\(count\)"\)/)
    expect(out.kotlin.entry).toMatch(/fun Named\(count: Long\) \{\s*Text\(text = "\$\{count\}"\)/)
  })
})
