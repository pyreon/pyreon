// `const t = { id: 1, name: 'a' }; return t`: on the web two types of one shape are one type, natively each is its own.
// The object has the type that the places of its variable ask for (literal-type.ts), wherever the variable is: a local, a
// constant of the file, a signal, a store, a model, another file. Two types asked for end the build with what to write;
// where no place asks, it is a type whose fields have the types of the values. What the values are is `fixtures/place-type-cases.ts.txt`; the sources here are compiled for both targets.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateKotlinFiles, validateSwiftFilesWithStubs, validateSwiftWithStubs } from './first-party-plugins'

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
type Mode = 'list-view' | 'grid'
${TYPES}
const HOME = { id: 1, name: 'home' }
const TABLE = { head: { id: 8, name: 'head' }, rest: [{ id: 9, name: 'rest' }] }
const REST = TABLE.rest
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
  const mode = signal<Mode>('grid')
  const change = () => {
    const spare = { id: 11, name: 'spare' }
    typed.update((ts) => [...ts, { id: 10, name: 'ten' }])
    maybe.update((t) => (t ? { ...t, name: 'again' } : spare))
    maybe.update((t) => { if (t) return null; return { id: 12, name: 'twelve' } })
    mode.update((m) => (m === 'grid' ? 'list-view' : 'grid'))
    mode.update(() => 'grid')
  }

  return (
    <Stack>
      <Row team={first} />
      <Row team={team()} onPick={(t) => { chosen.set(t); kept.set({ id: 5, name: t.name }) }} />
      <Row team={HOME} />
      <Text>{show(chosen())}{show(best())}{last().name}{maybe()?.name}{kept()?.name}{show(TABLE.head)}{show(REST[0]!)}{mode()}</Text>
      <Button onPress={pick}>pick</Button>
      <Button onPress={change}>change</Button>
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
  const change = () => { teams.update((ts) => [...ts, { id: 2, name: 'two' }]); mode.update((m) => (m === 'grid' ? 'list-view' : 'grid')) }
  return { teams, mode, lead, label, shown, best, add, texts, pick, change }
})
export const counter = model({ state: { count: 0 } })
  .views((self) => ({ label: () => each([1, 2], (n) => 'n' + n), more: () => each([1], (n) => 'm' + n + self.count()) }))
  .actions((self) => ({ measure: () => { const text = each([1], (n) => 'x' + n + self.count()); self.count.set(text.length) } }))
  .create()
export function Page() {
  const { store } = useTeams()
  const reset = () => {
    const first = { id: 3, name: 'three' }
    store.teams.set([first, { id: 4, name: 'four' }])
    useTeams().store.teams.update((ts) => [...ts, { id: 5, name: 'five' }])
    store.mode.set(store.teams().length > 2 ? 'list-view' : 'grid')
    store.mode.update((m) => (m === 'grid' ? 'list-view' : 'grid'))
  }

  return (
    <Stack>
      <Button onPress={reset}>reset</Button>
      <Button onPress={() => { store.add('a'); store.pick(store.shown()); store.change(); counter.measure() }}>add</Button>
      <Text>{store.label()}{named(store.shown())}{store.best().name}{store.lead()?.name}{store.texts()}{counter.label()}{counter.more()}</Text>
    </Stack>
  )
}`

// The object is a field of one that no type describes: of a constant, a signal, a computed or the result of a function.
const INSIDE = `import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
${TYPES}
const TABLE = { head: { id: 1, name: 'head' }, other: { id: 2, name: 'other' }, rest: [{ id: 3, name: 'rest' }] }
const state = signal({ lead: { id: 4, name: 'lead' }, deep: { all: [{ id: 5, name: 'deep' }] }, count: 2 })
export function made(id: number) { return { lead: { id, name: 'made' }, count: 2 } }
export function twin(id: number) { return { lead: { id, name: 'twin' }, count: 2 } }
export function rows(): string { return [{ team: { id: 6, name: 'row' }, count: 1 }].map((x) => x.team).map(show).join() }
export function Page() {
  const own = signal({ lead: { id: 7, name: 'own' }, count: 2 })
  const best = computed(() => ({ lead: { id: 8, name: 'best' }, count: 2 }))
  const spread = () => { const a = { lead: { id: 9, name: 'spread' }, count: 2 }; const b = { ...a, count: 3 }; own.set({ ...own(), lead: b.lead }) }

  return (
    <Stack>
      <Text>{show(TABLE.head)}{TABLE.rest.map(show).join()}{TABLE.other.name}</Text>
      <Text>{show(state().lead)}{state().deep.all.map(show).join()}{show(made(1).lead)}{greet(twin(1).lead)}{rows()}</Text>
      <Text>{show(own().lead)}{show(best().lead)}</Text>
      <Button onPress={spread}>spread</Button>
    </Stack>
  )
}`

describe('an object has the type its places ask for', () => {
  it('inside an object that no type describes', () => {
    const swift = emit(INSIDE, 'swift')
    for (const text of [
      '(head: Team(id: 1, name: "head"), other: __Obj0(id: 2, name: "other"), rest: [Team(id: 3, name: "rest")])', '(lead: Team(id: 4, name: "lead"), deep: StateTypeDeep(all: [Team(id: 5, name: "deep")]), count: 2)',
      'MadeResult(lead: Team(id: id, name: "made"), count: 2)', 'TwinResult(lead: User_(id: id, name: "twin"), count: 2)', '(team: Team(id: 6, name: "row"), count: 1)',
      '(lead: Team(id: 7, name: "own"), count: 2)', '(lead: Team(id: 8, name: "best"), count: 2)', '(lead: Team(id: 9, name: "spread"), count: 2)',
    ]) expect(swift).toContain(text)
    const kotlin = emit(INSIDE, 'kotlin')
    for (const text of [
      '(head = Team(id = 1L, name = "head"), other = __Obj0(id = 2L, name = "other"), rest = listOf(Team(id = 3L, name = "rest")))', '(lead = Team(id = 4L, name = "lead"), deep = StateTypeDeep(all = listOf(Team(id = 5L, name = "deep"))), count = 2L)',
      'MadeResult(lead = Team(id = id, name = "made"), count = 2L)', 'TwinResult(lead = User(id = id, name = "twin"), count = 2L)', '(team = Team(id = 6L, name = "row"), count = 1L)',
      '(lead = Team(id = 7L, name = "own"), count = 2L)', '(lead = Team(id = 8L, name = "best"), count = 2L)', '(lead = Team(id = 9L, name = "spread"), count = 2L)',
    ]) expect(kotlin).toContain(text)
  })

  it('in a component, its signals and the state of the file', () => {
    const swift = emit(COMPONENTS, 'swift')
    for (const text of [
      'let HOME = Team(id: 1, name: "home")', 'let first = Team(id: 1, name: "first")', 'var team: Team = Team(id: 1, name: "one")', 'var teams: [Team] = [Team(id: 1, name: "one")]',
      'var maybe: Team? = Team(id: 1, name: "maybe")', 'let t = Team(id: 3, name: "three")', 'let t = Team(id: 2, name: "y")', 'Team(id: 4, name: "best")', 'Team(id: 2, name: "chosen")', 'Team(id: 5, name: t.name)', 'User_(id: 7, name: "seven")',
      'TABLE = __Obj0(head: Team(id: 8, name: "head"), rest: [Team(id: 9, name: "rest")])', 'typed = (typed + [Team(id: 10, name: "ten")])', 'let spare = Team(id: 11, name: "spare")', 'return Team(id: 12, name: "twelve")', 'mode = (mode == .grid ? .listView : .grid)', 'mode = .grid',
    ]) expect(swift).toContain(text)
    const kotlin = emit(COMPONENTS, 'kotlin')
    for (const text of [
      'val HOME = Team(id = 1L, name = "home")', 'val first = Team(id = 1L, name = "first")', 'mutableStateOf(Team(id = 1L, name = "one"))', 'mutableStateOf(listOf(Team(id = 1L, name = "one")))',
      'mutableStateOf<Team?>(Team(id = 1L, name = "maybe"))', 'val t = Team(id = 3L, name = "three")', 'val t = Team(id = 2L, name = "y")', 'Team(id = 4L, name = "best")', 'Team(id = 2L, name = "chosen")', 'Team(id = 5L, name = t.name)', 'User(id = 7L, name = "seven")',
      'TABLE = __Obj0(head = Team(id = 8L, name = "head"), rest = listOf(Team(id = 9L, name = "rest")))', 'typed = (typed + listOf(Team(id = 10L, name = "ten")))', 'val spare = Team(id = 11L, name = "spare")', 'return Team(id = 12L, name = "twelve")', 'mode = (if (mode == Mode.grid) Mode.listView else Mode.grid)', 'mode = Mode.grid',
    ]) expect(kotlin).toContain(text)
  })

  it('in a store and a model, whose callbacks have the types of their places too', () => {
    const swift = emit(STATE, 'swift')
    for (const text of [
      'let t = Team(id: 1, name: name)', 'teams = (teams + [Team(id: 2, name: "two")])', 'mode = (mode == .grid ? .listView : .grid)',
      'let first = Team(id: 3, name: "three")', 'shared.teams = [first, Team(id: 4, name: "four")]', 'shared.teams + [Team(id: 5, name: "five")])', '.shared.mode = PyreonStore_teams.shared.teams.count > 2 ? .listView : .grid', '.shared.mode = (PyreonStore_teams.shared.mode == .grid ? .listView : .grid)', 'var lead: Team? = Team(id: 1, name: "lead")', 'var best: Team { (Team(id: 1, name: "best")) }', 'var mode: Mode = .grid', '{ n in "n" + String(n) }', '{ [self] n in "m" + String(n) + String(count) }', '{ [self] n in "x" + String(n) + String(count) }',
    ]) expect(swift).toContain(text)
    const kotlin = emit(STATE, 'kotlin')
    for (const text of [
      'val t = Team(id = 1L, name = name)', 'teams = (teams + listOf(Team(id = 2L, name = "two")))', 'mode = (if (mode == Mode.grid) Mode.listView else Mode.grid)',
      'val first = Team(id = 3L, name = "three")', '_teams.teams = listOf(first, Team(id = 4L, name = "four"))', '_teams.teams + listOf(Team(id = 5L, name = "five")))', '_teams.mode = if (PyreonStore_teams.teams.length > 2L) Mode.listView else Mode.grid', '_teams.mode = (if (PyreonStore_teams.mode == Mode.grid) Mode.listView else Mode.grid)', 'mutableStateOf<Team?>(Team(id = 1L, name = "lead"))', 'val best: Team get() = (Team(id = 1L, name = "best"))', 'mutableStateOf(Mode.grid)', '{ n -> "n" + (n).toString() }', '{ n -> "m" + (n).toString() + (count).toString() }',
    ]) expect(kotlin).toContain(text)
  })

  for (const [name, source] of [['components', COMPONENTS], ['stores and models', STATE], ['objects without a type', INSIDE]] as const) {
    it.runIf(isSwiftcAvailable())(`${name} compile for iOS`, () => {
      expect(validateSwiftWithStubs(emit(source, 'swift'))).toMatchObject({ ok: true })
    }, 600_000)

    it.runIf(isKotlincAvailable())(`${name} compile for Android`, () => {
      expect(validateKotlin(emit(source, 'kotlin'))).toMatchObject({ ok: true })
    }, 600_000)
  }
})

describe('an object without one type', () => {
  const HEAD = `import { computed, signal } from '@pyreon/reactivity'\nimport { Stack, Text } from '@pyreon/primitives'\nimport { defineStore } from '@pyreon/store'\n${TYPES}`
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
  const BOTH = 'goes to places of the types `User` and `Team`. On the web they are one type, on iOS and Android each is its own, and one value cannot be both. Write the type: '

  it.each([
    ['a local', "export function f(): string { const t = { id: 1, name: 'a' }; return t.name }"],
    ['a local of a component', "export function P() { const t = { id: 1, name: 'a' }; return <Text>{t.name}</Text> }"],
    ['one with its shape written', "export function f(): string { const t: { id: number; name: string } = { id: 1, name: 'a' }; return t.name }"],
    ['a list', "export function f(): number { const ts = [{ id: 1, name: 'a' }]; return ts.length }"],
    ['a constant of the file', "const HOME = { id: 1, name: 'a' }\nexport function f(): string { return HOME.name }"],
    ['the result of a function', "export function made(id: number) { return { id, name: 'a' } }\nexport function f(): string { return made(1).name }"],
    ['a signal', "export function P() { const t = signal({ id: 1, name: 'a' }); return <Text>{t().name}</Text> }"],
    ['a signal with its shape written', "export function P() { const t = signal<{ id: number; name: string }>({ id: 1, name: 'a' }); return <Text>{t().name}</Text> }"],
    ['a list in a signal', "export function P() { const t = signal([{ id: 1, name: 'a' }]); return <Text>{t().length}</Text> }"],
    ['a computed', "export function P() { const t = computed(() => ({ id: 1, name: 'a' })); return <Text>{t().name}</Text> }"],
  ])('%s that no place asks about has a type of its shape', (_, code) => {
    expect(refusals(code)).toEqual(['swift builds', 'kotlin builds'])
    for (const target of TARGETS) expect(emit(HEAD + code, target)).toMatch(/\bUser_?\(id( =|:) /)
  })

  // `Draft` stands first and has the same fields, and `a.note.toUpperCase()` builds only for a `Note`.
  it('among types of one shape it is the one whose fields have the types of the values', () => {
    const code = `import { signal } from '@pyreon/reactivity'
import { Button, Text } from '@pyreon/primitives'
type Draft = { k: number; note?: string }
type Loose = { k: number; note: string | number }
type Note = { k: number; note: string }
const ROWS = [{ k: 1, note: 'n' }]
export function P() {
  const a = { k: 1, note: 'n' }
  const s = signal({ k: 1, note: 'n' })

  return <Button onPress={() => { const b = { k: 2, note: 'm' }; s.set({ k: 3, note: 'o' }); console.log(b.note.toUpperCase()) }}><Text>{a.note.trim() + s().note.trim() + ROWS[0]!.note.trim()}</Text></Button>
}`
    for (const target of TARGETS) {
      const out = emit(code, target)
      expect(out.match(/\bNote\(k( =|:) /g), target).toHaveLength(5)
      expect(out).not.toMatch(/\b(Draft|Loose)\(k( =|:) /)
    }
  })

  it.each([
    ['a local', "export function f(): string { const t = { id: 1, name: 'a' }; return show(t) + greet(t) }", '`t`', '`const t: User = …`'],
    ['through another variable and a list', "export function f(): string { const t = { id: 1, name: 'a' }; const u = t; return show(u) + [t].map((x) => greet(x)).join() }", '`t`', '`const t: User = …`'],
    ['the result of a function', "function made(id: number) { return { id, name: 'a' } }\nexport function f(): string { return show(made(1)) + greet(made(2)) }", '`made`', '`function made(…): User`'],
    ['a field of an object', "const table = { head: { id: 1, name: 'a' } }\nexport function f(): string { return show(table.head) + greet(table.head) }", '`table`', 'its type'],
    ['a signal', "export function P() { const t = signal({ id: 1, name: 'a' }); return <Text>{show(t())}{greet(t())}</Text> }", '`t`', '`const t = signal<User>(…)`'],
  ])('%s that goes to places of two types ends the build', (_, code, name, advice) => {
    const message = `[Pyreon] ${name} ${advice === 'its type' ? BOTH.replace('the type: ', '') : BOTH}${advice}, and give the places of the other type a value of their own.`
    expect(refusals(code)).toEqual([message, message])
  })

  // What a signal is read through has no type of its own: it says nothing, and it goes where the signal goes.
  it.each([
    ['a computed', 'const t = computed(() => u())', 't()'],
    ['a computed with a body', 'const t = computed(() => { const x = u(); return x })', 't()'],
    ['a computed of a computed', 'const v = computed(() => t())\n  const t = computed(() => u())', 'v()'],
    ['a function', 'const go = () => { const x = u(); return x }', 'go()'],
    ['a function that calls another', 'const go = () => { const x = take(); return x }\n  const take = () => { const x = u(); return x }', 'go()'],
    ['a constant', 'const x = u()', 'x'],
  ])('a signal handed on by %s goes to the places of what hands it on', (_, declared, read) => {
    const page = (view: string): string => `function Card(props: { user: User }) { return <Text>{props.user.name}</Text> }\nfunction Badge(props: { team: Team }) { return <Text>{props.team.name}</Text> }\nexport function P() {\n  const u = signal({ id: 1, name: 'a' })\n  ${declared}\n  return <Stack>${view}</Stack>\n}`
    const both = `[Pyreon] \`u\` ${BOTH}\`const u = signal<User>(…)\`, and give the places of the other type a value of their own.`
    expect(refusals(page(`<Card user={u()} /><Badge team={${read}} />`))).toEqual([both, both])
    expect(refusals(page(`<Badge team={${read}} />`))).toEqual(['swift builds', 'kotlin builds'])
    expect(transform(HEAD + page(`<Badge team={${read}} />`), { target: 'swift' }).code).toContain('var u: Team = Team(id: 1, name: "a")')
  })

  it.each([
    ['a list of a signal', 'const u = signal([{ id: 1, name: \'a\' }])\n  const some = computed(() => u().filter((x) => x.id > 0))', 'u()[0]!', 'some()[0]!'],
    ['a field of a signal', 'const u = signal({ lead: { id: 1, name: \'a\' } })\n  const lead = computed(() => u().lead)', 'u().lead', 'lead()'],
  ])('%s too', (_, declared, first, second) => {
    const code = `export function P() {\n  ${declared}\n  return <Stack><Text>{show(${first})}</Text><Text>{greet(${second})}</Text></Stack>\n}`
    for (const refusal of refusals(code)) expect(refusal).toContain(' goes to places of the types ')
  })

  it('a computed of a signal of the file, and a getter of a store', () => {
    const file = "const u = signal({ id: 1, name: 'a' })\nconst t = computed(() => u())\nexport function P() { return <Stack><Text>{show(u())}</Text><Text>{greet(t())}</Text></Stack> }"
    const store = "const useShop = defineStore('shop', () => { const u = signal({ id: 1, name: 'a' }); const t = computed(() => u()); return { u, t } })\nexport function P() { const { store } = useShop(); return <Stack><Text>{show(store.u())}</Text><Text>{greet(store.t())}</Text></Stack> }"
    for (const code of [file, store]) for (const refusal of refusals(code)) expect(refusal).toContain(' goes to places of the types ')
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
