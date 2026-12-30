// `const t = { id: 1, name: 'a' }; return t`: on the web two types of one shape are one type, natively each is its own.
// The object has the type that the places of its variable ask for (literal-type.ts), wherever the variable is: a local, a
// constant of the file, a signal, a store, a model, another file. Two types asked for, or none, end the build with what
// to write. What the values are is `fixtures/place-type-cases.ts.txt`; the sources here are compiled for both targets.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const emit = (source: string, target: Target): string => {
  const { code, warnings } = transform(source, { target })
  expect(warnings, target).toEqual([])

  return code
}

const TYPES = `type User = { id: number; name: string }
type Team = { id: number; name: string }
export function show(t: Team): string { return t.name }
export function greet(u: User): string { return u.name }
`

const COMPONENTS = `import { computed, signal } from '@pyreon/reactivity'
import { Button, For, Stack, Text } from '@pyreon/primitives'
${TYPES}
const HOME = { id: 1, name: 'home' }
const chosen = signal({ id: 2, name: 'chosen' })
const kept = signal<Team | null>({ id: 3, name: 'kept' })
const best = computed(() => ({ id: 4, name: 'best' }))
export function Row(props: { team: Team; onPick?: (t: Team) => void }) { return <Text>{props.team.name}</Text> }
export function Page() {
  const first = { id: 1, name: 'first' }
  const team = signal({ id: 1, name: 'one' })
  const teams = signal([{ id: 1, name: 'one' }])
  const typed = signal<Team[]>([])
  const maybe = signal<Team | null>({ id: 1, name: 'maybe' })
  const last = computed<Team>(() => { if (teams().length > 1) return { id: 1, name: 'x' }; const t = { id: 2, name: 'y' }; return t })
  const pick = () => { const t = { id: 3, name: 'three' }; team.set(t); typed.set([...typed(), t]); maybe.set(null) }

  return (
    <Stack>
      <Row team={first} />
      <Row team={team()} onPick={(t) => { chosen.set(t); kept.set({ id: 5, name: t.name }) }} />
      <Row team={HOME} />
      <Text>{show(chosen())}{show(best())}{last().name}{maybe()?.name}{kept()?.name}</Text>
      <Button onPress={pick}>pick</Button>
      <For each={teams()} by={(t) => t.id}>{(t) => <Row team={t} />}</For>
      <For each={[{ id: 7, name: 'seven' }]} by={(u) => u.id}>{(u) => <Text>{greet(u)}</Text>}</For>
    </Stack>
  )
}`

const STATE = `import { computed, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
${TYPES}
export function each(ns: number[], f: (n: number) => string): string { return ns.map(f).join() }
export function named(m: Mode): string { return m }
export const useTeams = defineStore('teams', () => {
  const teams = signal<Team[]>([])
  const mode = signal<Mode>('grid')
  const lead = signal<Team | null>({ id: 1, name: 'lead' })
  const label = computed(() => each([1, 2], (n) => 'n' + n))
  const shown = computed<Mode>(() => (teams().length > 1 ? 'grid' : 'list-view'))
  const best = computed<Team>(() => ({ id: 1, name: 'best' }))
  const add = (name: string) => { const t = { id: 1, name }; teams.set([...teams(), t]) }
  const texts = (): string => each([1], (n) => { const x = n > 0 || false; return 'x' + x + n })
  const pick = (m: Mode) => { mode.set(m); lead.set(null) }
  return { teams, mode, lead, label, shown, best, add, texts, pick }
})
export const counter = model({ state: { count: 0 } })
  .views((self) => ({ label: () => each([1, 2], (n) => 'n' + n), more: () => each([1], (n) => 'm' + n + self.count()) }))
  .actions((self) => ({ measure: () => { const text = each([1], (n) => 'x' + n + self.count()); self.count.set(text.length) } }))
  .create()
export function Page() {
  const { store } = useTeams()

  return (
    <Stack>
      <Button onPress={() => { store.add('a'); store.pick(store.shown()); counter.measure() }}>add</Button>
      <Text>{store.label()}{named(store.shown())}{store.best().name}{store.lead()?.name}{store.texts()}{counter.label()}{counter.more()}</Text>
    </Stack>
  )
}`

describe('an object has the type its places ask for', () => {
  it('in a component, its signals and the state of the file', () => {
    const swift = emit(COMPONENTS, 'swift')
    for (const text of [
      'let HOME = Team(id: 1, name: "home")', 'let first = Team(id: 1, name: "first")', 'var team: Team = Team(id: 1, name: "one")', 'var teams: [Team] = [Team(id: 1, name: "one")]',
      'var maybe: Team? = Team(id: 1, name: "maybe")', 'let t = Team(id: 3, name: "three")', 'let t = Team(id: 2, name: "y")', 'Team(id: 4, name: "best")', 'Team(id: 2, name: "chosen")', 'Team(id: 5, name: t.name)', 'User_(id: 7, name: "seven")',
    ]) expect(swift).toContain(text)
    const kotlin = emit(COMPONENTS, 'kotlin')
    for (const text of [
      'val HOME = Team(id = 1L, name = "home")', 'val first = Team(id = 1L, name = "first")', 'mutableStateOf(Team(id = 1L, name = "one"))', 'mutableStateOf(listOf(Team(id = 1L, name = "one")))',
      'mutableStateOf<Team?>(Team(id = 1L, name = "maybe"))', 'val t = Team(id = 3L, name = "three")', 'val t = Team(id = 2L, name = "y")', 'Team(id = 4L, name = "best")', 'Team(id = 2L, name = "chosen")', 'Team(id = 5L, name = t.name)', 'User(id = 7L, name = "seven")',
    ]) expect(kotlin).toContain(text)
  })

  it('in a store and a model, whose callbacks have the types of their places too', () => {
    const swift = emit(STATE, 'swift')
    for (const text of [
      'let t = Team(id: 1, name: name)', 'var lead: Team? = Team(id: 1, name: "lead")', 'var best: Team { (Team(id: 1, name: "best")) }', 'var mode: Mode = .grid', '{ n in "n" + String(n) }', '{ n in "m" + String(n) + String(count) }', '{ n in "x" + String(n) + String(count) }',
    ]) expect(swift).toContain(text)
    const kotlin = emit(STATE, 'kotlin')
    for (const text of [
      'val t = Team(id = 1L, name = name)', 'mutableStateOf<Team?>(Team(id = 1L, name = "lead"))', 'val best: Team get() = (Team(id = 1L, name = "best"))', 'mutableStateOf(Mode.grid)', '{ n -> "n" + (n).toString() }', '{ n -> "m" + (n).toString() + (count).toString() }',
    ]) expect(kotlin).toContain(text)
  })

  for (const [name, source] of [['components', COMPONENTS], ['stores and models', STATE]] as const) {
    it.runIf(isSwiftcAvailable())(`${name} compile for iOS`, () => {
      expect(validateSwiftWithStubs(emit(source, 'swift'))).toMatchObject({ ok: true })
    }, 600_000)

    it.runIf(isKotlincAvailable())(`${name} compile for Android`, () => {
      expect(validateKotlin(emit(source, 'kotlin'))).toMatchObject({ ok: true })
    }, 600_000)
  }
})

describe('an object without one type', () => {
  const HEAD = `import { computed, signal } from '@pyreon/reactivity'\nimport { Text } from '@pyreon/primitives'\n${TYPES}`
  /** What the build says about `code`, for each target. */
  const refusals = (code: string): string[] =>
    TARGETS.map((target) => {
      try {
        transform(HEAD + code, { target })
      } catch (error) {
        return String(error).replace(/^.*failed in emit: /, '')
      }

      return `${target} builds`
    })
  const NOBODY = 'has the shape of `User` and `Team`. On iOS and Android each is a type of its own, and no place it goes to says which one it is. Write the type: '
  const BOTH = 'goes to places of the types `User` and `Team`. On the web they are one type, on iOS and Android each is its own, and one value cannot be both. Write the type: '

  it.each([
    ['a local', "export function f(): string { const t = { id: 1, name: 'a' }; return t.name }", '`t`', '`const t: User = …`'],
    ['a list', "export function f(): number { const ts = [{ id: 1, name: 'a' }]; return ts.length }", '`ts`', '`const ts: User[] = …`'],
    ['a constant of the file', "const HOME = { id: 1, name: 'a' }\nexport function f(): string { return HOME.name }", '`HOME`', '`const HOME: User = …`'],
    ['the result of a function', "export function made(id: number) { return { id, name: 'a' } }", '`made`', '`function made(…): User`'],
    ['a signal', "export function P() { const t = signal({ id: 1, name: 'a' }); return <Text>{t().name}</Text> }", '`t`', '`const t = signal<User>(…)`'],
    ['a list in a signal', "export function P() { const t = signal([{ id: 1, name: 'a' }]); return <Text>{t().length}</Text> }", '`t`', '`const t = signal<User[]>(…)`'],
    ['a computed', "export function P() { const t = computed(() => ({ id: 1, name: 'a' })); return <Text>{t().name}</Text> }", '`t`', '`const t = computed<User>(…)`'],
  ])('%s that no place says the type of ends the build', (_, code, name, advice) => {
    const message = `[Pyreon] The object \`{ id, name }\` of ${name} ${NOBODY}${advice}.`
    expect(refusals(code)).toEqual([message, message])
  })

  it.each([
    ['a local', "export function f(): string { const t = { id: 1, name: 'a' }; return show(t) + greet(t) }", '`t`', '`const t: User = …`'],
    ['through another variable and a list', "export function f(): string { const t = { id: 1, name: 'a' }; const u = t; return show(u) + [t].map((x) => greet(x)).join() }", '`t`', '`const t: User = …`'],
    ['the result of a function', "function made(id: number) { return { id, name: 'a' } }\nexport function f(): string { return show(made(1)) + greet(made(2)) }", '`made`', '`function made(…): User`'],
    ['a signal', "export function P() { const t = signal({ id: 1, name: 'a' }); return <Text>{show(t())}{greet(t())}</Text> }", '`t`', '`const t = signal<User>(…)`'],
  ])('%s that goes to places of two types ends the build', (_, code, name, advice) => {
    const message = `[Pyreon] ${name} ${BOTH}${advice}, and give the places of the other type a value of their own.`
    expect(refusals(code)).toEqual([message, message])
  })

  it('a type that the source has no name for is told by its fields', () => {
    const twoShapes = "function a(p: { at: number; name?: string }): number { return p.at }\nfunction b(p: { at: number; tag?: string }): number { return p.at }\nexport function f(): number { const t = { at: 1 }; return a(t) + b(t) }"
    const message = '[Pyreon] `t` goes to places of the types `{ at, name }` and `{ at, tag }`. On the web they are one type, on iOS and Android each is its own, and one value cannot be both. Declare one type for these places, and write its name there.'
    expect(refusals(twoShapes)).toEqual([message, message])
    // A parameter with a shape is the first type that has it, so a value for it cannot be the second.
    const shapeAndTeam = "function a(p: { id: number; name: string }): number { return p.id }\nexport function f(): string { const t = { id: 1, name: 'a' }; return show(t) + a(t) }"
    const both = `[Pyreon] \`t\` ${BOTH}\`const t: User = …\`, and give the places of the other type a value of their own.`
    expect(refusals(shapeAndTeam)).toEqual([both, both])
  })

  it('a written type is enough, and so is a shape that one type has', () => {
    for (const code of [
      "export function f(): string { const t: User = { id: 1, name: 'a' }; return t.name }",
      "export function f(): string { const t = { id: 1, name: 'a' } satisfies User; return t.name }",
      "export function P() { const t = signal<User>({ id: 1, name: 'a' }); return <Text>{t().name}</Text> }",
      "type Spot = { x: number; y: number }\nexport function f(): number { const s = { x: 1, y: 2 }; return s.x }",
      "export function f(): string { const { name } = { id: 1, name: 'a' }; return name }",
      "function a(p: { id: number; name: string }): number { return p.id }\nexport function f(): number { const t = { id: 1, name: 'a' }; return a(t) }",
      "type Gap = { at: number | null }\nfunction a(p: { at: number }): number { return p.at }\nexport function f(): number { const t = { at: 1 }; return t.at }\nexport function g(): number { const t = { at: 1 }; return a(t) }",
    ]) expect(refusals(code), code).toEqual(['swift builds', 'kotlin builds'])
  })
})

describe('types that another file declares', () => {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-literal-types-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  // The page imports `User`; it knows `Team` and `Mode` only from what `Teams.tsx` declares, two files away.
  const files = (types: string): Record<string, string> => ({
    [types]: `export type User = { id: number; name: string }
export type Team = { id: number; name: string }
export type Mode = 'list-view' | 'grid'
`,
    'Teams.tsx': `import { Text } from '@pyreon/primitives'
import type { Mode, Team } from './${types.replace(/\.\w+$/, '')}'
export const HOME: Team = { id: 1, name: 'home' }
export function show(t: Team): string { return t.name }
export function make(): Team { return { id: 2, name: 'made' } }
export function named(m: Mode): string { return m }
export function each(ts: Team[], f: (t: Team, m: Mode) => string): string { return ts.map((t) => f(t, 'grid')).join() }
export function Row(props: { team: Team; mode?: Mode }) { return <Text>{props.team.name}</Text> }
`,
    'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
import type { User } from './${types.replace(/\.\w+$/, '')}'
import { each, HOME, make, named, Row, show } from './Teams'
export function greet(u: User): string { return u.name }
export function texts(isHome: boolean): string {
  const t = { id: 3, name: 'three' }
  const list = [{ id: 4, name: 'four' }]
  const one = isHome ? HOME : { id: 5, name: 'five' }
  let last = make()
  last = { id: 6, name: 'six' }
  return show(t) + each(list, (x, m) => x.name + m) + one.name + last.name + named('list-view')
}
export function App() {
  const team = signal(HOME)
  const other = { id: 7, name: 'seven' }

  return <Stack><Row team={other} mode="list-view" /><Button onPress={() => team.set({ id: 8, name: 'eight' })}>{greet({ id: 9, name: 'nine' })}</Button><Text>{team().name}</Text></Stack>
}
`,
  })

  const compile = (project: Record<string, string>, target: Target): Record<string, string> => {
    for (const [name, text] of Object.entries(project)) writeFileSync(join(root, name), text)
    const compiled = Object.keys(project).filter((name) => name.endsWith('.tsx'))
    const compiledModules = compiled.map((name) => join(root, name))

    return Object.fromEntries(
      compiled.map((name) => {
        const { code, warnings } = transform(project[name]!, { target, filename: join(root, name), compiledModules })
        expect(warnings, `${name}, ${target}`).toEqual([])

        return [name, code]
      }),
    )
  }

  it('reach the values of a file that knows them only from a function, a constant or a component', () => {
    const swift = compile(files('types.tsx'), 'swift')['App.tsx']!
    for (const text of ['let t = Team(id: 3', 'let list = [Team(id: 4', 'HOME : Team(id: 5', 'last = Team(id: 6', 'named(.listView)', 'let other = Team(id: 7', 'mode: .listView', 'team = Team(id: 8', 'greet(User_(id: 9']) expect(swift).toContain(text)
    const kotlin = compile(files('types.tsx'), 'kotlin')['App.tsx']!
    for (const text of ['val t = Team(id = 3L', 'val list = listOf(Team(id = 4L', 'HOME else Team(id = 5L', 'last = Team(id = 6L', 'named(Mode.listView)', 'val other = Team(id = 7L', 'mode = Mode.listView', 'team = Team(id = 8L', 'greet(User(id = 9L']) expect(kotlin).toContain(text)
  })

  it.runIf(isSwiftcAvailable())('compile for iOS', () => {
    expect(validateSwiftFilesWithStubs(Object.values(compile(files('types.tsx'), 'swift')))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compile for Android', async () => {
    expect(await validateKotlinFiles(Object.values(compile(files('types.tsx'), 'kotlin')))).toMatchObject({ ok: true })
  }, 600_000)
})
