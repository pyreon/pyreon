// An app's files compile into one Swift module and one Kotlin package, and TypeScript lets each file have its types to
// itself. So each type gets one native name for the whole app (`type-names.ts`): two files can both have an
// `interface Props`, a type can have a component's name, and an import can call a type something else.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { kotlinIdent, swiftIdent } from '../identifier-safety'
import { createModuleIndex } from '../module-index'
import { typeNamesOfApp, withNativeTypeNames } from '../type-names'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, transformOrRefusal, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-type-names-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]
type Files = Record<string, string>

const HEAD = `import { computed, signal } from '@pyreon/reactivity'
import { Press, Stack, Text } from '@pyreon/primitives'
`

let seq = 0

/** What each `.tsx` file of an app compiles to, by its path. */
function compile(files: Files, target: Target): Record<string, { code: string; warnings: string[] }> {
  const dir = join(root, `app${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const compiledModules = Object.keys(files).filter((name) => name.endsWith('.tsx')).map((name) => join(dir, name))
  const moduleIndex = createModuleIndex({ compiledModules })

  return Object.fromEntries(compiledModules.map((filename) => [filename.slice(dir.length + 1), transform(files[filename.slice(dir.length + 1)]!, { target, filename, moduleIndex, compiledModules })]))
}

const typesIn = (code: string): string[] => [...code.matchAll(/^(?:struct|enum class|enum|data class) ([^\s(:]+)(?!.*: View\b)/gm)].map((m) => m[1]!)

const APPS: Record<string, { files: Files; types: Record<Target, Record<string, string[]>> }> = {
  'two files with a type of the same name': {
    files: {
      'Cart.tsx': `${HEAD}interface Row { title: string }
export function Cart() { const r = signal<Row>({ title: 'x' }); return <Text>{r().title}</Text> }`,
      'Total.tsx': `${HEAD}interface Row { count: number }
const next = (row: Row): Row => ({ count: row.count + 1 })
export function Total() { const r = signal<Row>({ count: 1 }); return <Press onPress={() => r.set(next(r()))}><Text>{r().count}</Text></Press> }`,
      'App.tsx': `${HEAD}import { Cart } from './Cart'
import { Total } from './Total'
export function App() { return <Stack><Cart /><Total /></Stack> }`,
    },
    types: both({ 'Cart.tsx': ['Row_Cart'], 'Total.tsx': ['Row_Total'], 'App.tsx': [] }),
  },
  'the exported one of them keeps its name': {
    files: {
      'models.tsx': `export interface Row { title: string }
export const first: Row = { title: 'a' }`,
      'List.tsx': `${HEAD}import { first, type Row } from './models'
export function List() { const r = signal<Row>(first); return <Text>{r().title}</Text> }`,
      'Grid.tsx': `${HEAD}type Row = { cells: number }
export function Grid() { const r = signal<Row>({ cells: 2 }); return <Text>{r().cells}</Text> }`,
    },
    types: both({ 'models.tsx': ['Row'], 'List.tsx': [], 'Grid.tsx': ['Row_Grid'] }),
  },
  'two pages called index': {
    files: {
      'routes/index.tsx': `${HEAD}interface Props { a: string }
export const home = (props: Props): string => props.a
export function Home() { return <Text>{home({ a: 'x' })}</Text> }`,
      'routes/posts/index.tsx': `${HEAD}interface Props { b: string }
export const posts = (props: Props): string => props.b
export function Posts() { return <Text>{posts({ b: 'x' })}</Text> }`,
    },
    types: both({ 'routes/index.tsx': ['Props_routes_index'], 'routes/posts/index.tsx': ['Props_posts_index'] }),
  },
  'a type and a component of the same name': {
    files: {
      'Card.tsx': `${HEAD}export interface Card { title: string }
export function Card(props: { card: Card }) { return <Text>{props.card.title}</Text> }`,
      'App.tsx': `${HEAD}import { Card } from './Card'
export function App() { const c = signal<Card>({ title: 'x' }); return <Card card={c()} /> }`,
    },
    types: both({ 'Card.tsx': ['Card_Card'], 'App.tsx': [] }),
  },
  'a type and a constant of the same name, which other files import': {
    files: {
      'mode.tsx': `export type Mode = 'light' | 'dark'
export const Mode: Mode = 'dark'
export type Limits = { max: number }
const DEFAULTS: Limits = { max: 10 }
export const Limits = DEFAULTS`,
      'index.ts': `export { Mode, Limits } from './mode'
export { Limits as Bounds } from './mode'`,
      'Named.tsx': `${HEAD}import { Limits, Mode } from './mode'
const isOver = (n: number, limits: Limits): boolean => n > limits.max
export function Named() { const m = signal<Mode>(Mode); return <Text>{m()}{isOver(11, Limits) ? 'over' : 'under'}{Limits.max}</Text> }`,
      'Barrel.tsx': `${HEAD}import { type Bounds, Limits, Mode } from './index'
import type * as All from './mode'
const twice = (limits: All.Limits): number => limits.max * 2
const less = (limits: Bounds): number => limits.max - 1
export function Barrel() { const m = signal<Mode>(Mode); return <Text>{m()}{twice(Limits)}{less(Limits)}</Text> }`,
    },
    types: both({ 'mode.tsx': ['Limits', 'Mode'], 'Named.tsx': [], 'Barrel.tsx': [] }),
  },
  'types that a file reads through a namespace import': {
    files: {
      'models.ts': `export interface Row { title: string; at?: Side }
export type Side = 'left' | 'right'`,
      'App.tsx': `${HEAD}import type * as models from './models'
import type { Side } from './models'
interface Wide { row: models.Row; side: models.Side }
export function App() { const r = signal<models.Row>({ title: 'x' }); const all = signal<models.Row[]>([{ title: 'y' }]); const s = signal<Side>('left'); const side = signal<models.Side>('right'); const w = signal<Wide>({ row: { title: 'z' }, side: 'left' }); return <Text>{r().title}{all()[0]!.title}{s()}{side()}{w().row.title}</Text> }`,
    },
    // A file without a component has no code of its own.
    types: both({ 'App.tsx': ['Row', 'Side', 'Wide'] }),
  },
  'a constant with the name of a type of another file': {
    files: {
      'types.tsx': `export interface Row { title: string }
export const titleOf = (row: Row): string => row.title`,
      'App.tsx': `${HEAD}import { titleOf } from './types'
export const Row = 'none'
export function App() { return <Text>{titleOf({ title: Row })}</Text> }`,
    },
    types: both({ 'types.tsx': ['Row'], 'App.tsx': [] }),
  },
  'a type and a constant that are the default of their files': {
    files: {
      'size.tsx': `type Gap = { width: number }
const Gap: Gap = { width: 4 }
export default Gap`,
      'row.tsx': `export default interface Row$ { title: string }`,
      'App.tsx': `${HEAD}import Gap from './size'
import Entry from './row'
const title = (row: Entry): string => row.title
export function App() { return <Text>{title({ title: 'x' })}{Gap.width}</Text> }`,
    },
    types: both({ 'size.tsx': ['Gap'], 'row.tsx': ['Row_'], 'App.tsx': [] }),
  },
  'a type that is the default of its file': {
    files: {
      'row.tsx': `export default interface Row { title: string }
export const first = 'x'`,
      'kind.tsx': `enum Kind { New = 'new', Old = 'old' }
export default Kind`,
      'cell.tsx': `interface Cell { row: number }
export { Cell as default }`,
      'index.ts': `export { default as Slot } from './cell'`,
      'App.tsx': `${HEAD}import Entry, { first } from './row'
import type Line from './row'
import State from './kind'
import type { Slot } from './index'
const title = (row: Entry): string => row.title
const last = (row: Line): string => row.title
const where = (slot: Slot): number => slot.row
export function App() { const k = signal<State>(State.New); return <Text>{title({ title: first })}{last({ title: 'y' })}{where({ row: 1 })}{k() === State.Old ? 'old' : 'new'}</Text> }`,
    },
    types: both({ 'row.tsx': ['Row'], 'kind.tsx': ['Kind'], 'cell.tsx': ['Cell'], 'App.tsx': [] }),
  },
  'a type under other names, through a barrel and in an import': {
    files: {
      'types.ts': `export interface Row { title: string }
export enum Kind { New = 'new', Old = 'old' }`,
      'index.ts': `export { type Row as Item, Kind as State } from './types'`,
      'App.tsx': `${HEAD}import { type Item as Entry, State as Phase } from './index'
import type { Row } from './types'
const title = (row: Row): string => row.title
export function App() {
  const r = signal<Entry>({ title: 'x' })
  const k = signal<Phase>(Phase.New)
  return <Text>{title(r())}{k() === Phase.Old ? 'old' : 'new'}</Text>
}`,
    },
    types: both({ 'App.tsx': ['Kind', 'Row'] }),
  },
  'types with names of the platform': {
    files: {
      'types.tsx': `export interface Text { text: string }
export type Color = 'red' | 'blue'
export interface Role { name: string; color: Color }
export const Role = 'admin'
export interface Row { id: number }
export interface Column { width?: number; onPress?: () => void }`,
      'App.tsx': `${HEAD}import { Color, Role, type Column, type Row, type Text as Line } from './types'
import type { Text as Words } from './types'
const say = (line: Line): Words => ({ text: line.text })
const Icon = 'x'
const paint = (role: Role): Color => role.color
export function App() {
  const rows = signal<Row[]>([{ id: 1 }])
  const c = signal<Column>({ width: 1 })
  return <Stack direction="row"><Press onPress={() => c().onPress?.()}><Text>{say({ text: 'a' }).text}{Icon}{Role}{paint({ name: 'b', color: 'red' })}</Text></Press><Text>{rows().length}</Text></Stack>
}`.replace('import { Color,', 'import { type Color,'),
    },
    types: {
      // `App.tsx` reads the type `Text` under two other names and has the element of that name.
      swift: { 'types.tsx': ['Color_', 'Column', 'Role', 'Row', 'Text_types'], 'App.tsx': [] },
      kotlin: { 'types.tsx': ['Color_', 'Column_', 'Role_', 'Row', 'Text_'], 'App.tsx': [] },
    },
  },
  'a layout whose other name is a type of another file': {
    files: {
      'row.tsx': 'export interface Row { onPress: () => void }',
      'App.tsx': `${HEAD}import type { Row } from './row'
export interface Row_ { id: number }
export function App() {
  const r = signal<Row>({ onPress: () => {} })
  const other = signal<Row_>({ id: 1 })
  return <Press onPress={() => r().onPress()}><Text>{other().id}</Text></Press>
}`,
    },
    types: { swift: { 'row.tsx': ['Row'], 'App.tsx': ['Row_'] }, kotlin: { 'row.tsx': ['Row_row'], 'App.tsx': ['Row_'] } },
  },
  'components with names of the platform and of elements': {
    files: {
      'Text.tsx': `import { Stack as Box, Text as Words } from '@pyreon/primitives'
export interface Text { label: string }
export default function Text(props: Text) { return <Box><Words>{props.label}</Words></Box> }
export function Stack(props: { label: string }) { return <Box><Text label={props.label} /></Box> }
export function Button(props: { label: string }) { return <Words>{props.label}</Words> }`,
      'ui.ts': `export { default as Text, Button, Stack } from './Text'`,
      'App.tsx': `import { Heading as Title, Stack as Column } from '@pyreon/primitives'
import Text from './Text'
import { Button, Stack } from './ui'
function Heading(props: { label: string }) { return <Title>{props.label}</Title> }
export function App() { return <Column><Heading label="a" /><Text label="b" /><Stack label="c" /><Button label="d" /></Column> }`,
    },
    types: both({ 'Text.tsx': ['Text_Text'], 'App.tsx': [] }),
  },
  'objects inside a type, whose names would be ones of the platform': {
    files: {
      'App.tsx': `${HEAD}interface Border { stroke: { dashed: boolean }; size: { value: number } }
const isDashed = (border: Border): boolean => border.stroke.dashed
const keyboard: { open: boolean } = { open: true }
export function App() { const b = signal<Border>({ stroke: { dashed: true }, size: { value: 1 } }); return <Text>{isDashed(b()) ? b().size.value : 2}{keyboard.open ? 1 : 2}</Text> }`,
    },
    types: both({ 'App.tsx': ['Border', 'BorderSize', 'BorderStrokeShape', 'KeyboardTypeShape'] }),
  },
  'names that no native type can have': {
    files: {
      'types.tsx': `export type Mode$ = 'a' | 'b'
export type Row$ = { mode: Mode$; id: number }
export const first: Row$ = { mode: 'a', id: 1 }`,
      'App.tsx': `${HEAD}import { first, type Mode$, type Row$ } from './types'
interface open { n: number }
type val = 'x' | 'y'
export function App() {
  const m = signal<Mode$>('a')
  const rows = signal<Row$[]>([first, { mode: 'b', id: 2 }])
  const o = signal<open>({ n: 1 })
  const v = signal<val>('x')
  const isB = computed(() => m() === 'b')
  return <Press onPress={() => { m.set('b'); v.set('y') }}><Text>{m()}{isB() ? 1 : 2}{rows().filter((r) => r.mode === 'b').length}{o().n}{v()}</Text></Press>
}`,
    },
    types: {
      swift: { 'types.tsx': ['Mode_', 'Row_'], 'App.tsx': ['open_', 'val'] },
      kotlin: { 'types.tsx': ['Mode_', 'Row_'], 'App.tsx': ['open', 'val_'] },
    },
  },
  'two names of one file that only differ in such a character': {
    files: {
      'App.tsx': `${HEAD}type Book$ = { title: string }
type Book_ = { pages: number }
export function App() { const a = signal<Book$>({ title: 'x' }); const b = signal<Book_>({ pages: 1 }); return <Text>{a().title}{b().pages}</Text> }`,
    },
    types: both({ 'App.tsx': ['Book_', 'Book_App'] }),
  },
  'a type whose name a file that uses it has for something else': {
    files: {
      'models.ts': `export interface Row { title: string }
export interface Element { title: string }
export interface Caption { title: string }
export interface Label { title: string }
export interface Cell { width: number }
export interface Plain { title: string }`,
      'ui.ts': `export { Text as Label } from '@pyreon/primitives'`,
      'Grid.tsx': `import { Row } from '@pyreon/coolgrid'
import { Text } from '@pyreon/primitives'
import type { Row as Entry } from './models'
const titleOf = (entry: Entry): string => entry.title
export function Grid() { return <Row><Text>{titleOf({ title: 'x' })}</Text></Row> }`,
      'Box.tsx': `import { Element } from '@pyreon/elements'
import { Text } from '@pyreon/primitives'
import type * as models from './models'
const nameOf = (entry: models.Element): string => entry.title
export function Box() { return <Element><Text>{nameOf({ title: 'x' })}</Text></Element> }`,
      'Alias.tsx': `import { Text as Caption } from '@pyreon/primitives'
import type { Caption as Entry } from './models'
const captionOf = (entry: Entry): string => entry.title
export function Alias() { return <Caption>{captionOf({ title: 'x' })}</Caption> }`,
      'Passed.tsx': `import { Label } from './ui'
import type { Label as Entry } from './models'
const labelOf = (entry: Entry): string => entry.title
export function Passed() { return <Label>{labelOf({ title: 'x' })}</Label> }`,
      'Inside.tsx': `${HEAD}import type { Cell as Entry, Plain as Free } from './models'
const doubled = (entry: Entry): number => { const Cell = 2; return entry.width * Cell }
const plain = (entry: Free): string => entry.title
export function Inside() { return <Text>{doubled({ width: 4 })}{plain({ title: 'x' })}</Text> }`,
    },
    types: both({ 'Grid.tsx': ['Row_models'], 'Box.tsx': ['Element_models'], 'Alias.tsx': ['Caption_models'], 'Passed.tsx': ['Label_models'], 'Inside.tsx': ['Cell_models', 'Plain'] }),
  },
  'a type that a barrel gives another name, beside something else of its own': {
    files: {
      'models.ts': `export interface Row { title: string }
export interface Label { title: string }
export interface Caption { title: string }
export interface Cell { width: number }`,
      'types.ts': `import type { Cell as Box } from './models'
export type { Row as Entry } from './models'
export type { Box }`,
      'Grid.tsx': `import { Row } from '@pyreon/coolgrid'
import { Text } from '@pyreon/primitives'
import type { Entry } from './types'
const titleOf = (entry: Entry): string => entry.title
export function Grid() { return <Row><Text>{titleOf({ title: 'x' })}</Text></Row> }`,
      'Inside.tsx': `${HEAD}import type { Box } from './types'
const doubled = (box: Box): number => { const Cell = 2; const other: Box = { width: Cell }; return other.width * box.width }
export function Inside() { return <Text>{doubled({ width: 4 })}</Text> }`,
      'ui.ts': `export { Text as Label } from '@pyreon/primitives'
export type { Label as LabelData } from './models'`,
      'Named.tsx': `${HEAD}import type { LabelData } from './ui'
const labelOf = (data: LabelData): string => data.title
export function Named() { return <Text>{labelOf({ title: 'x' })}</Text> }`,
      'parts.ts': `export { Text as Caption } from '@pyreon/primitives'`,
      'all.ts': `export * from './parts'
export type { Caption as CaptionData } from './models'`,
      'Star.tsx': `${HEAD}import type { CaptionData } from './all'
const captionOf = (data: CaptionData): string => data.title
export function Star() { return <Text>{captionOf({ title: 'x' })}</Text> }`,
      'Shown.tsx': `import { Stack } from '@pyreon/primitives'
import { Caption } from './all'
import { Label } from './ui'
export function Shown() { return <Stack><Caption>x</Caption><Label>y</Label></Stack> }`,
    },
    types: both({ 'Grid.tsx': ['Row_models'], 'Inside.tsx': ['Cell_models'], 'Named.tsx': ['Label_models'], 'Star.tsx': ['Caption_models'], 'Shown.tsx': [] }),
  },
  'a type and the second constant of a declaration': {
    files: {
      'mode.tsx': `export interface Mode { title: string }
export const titleOf = (mode: Mode): string => mode.title`,
      'App.tsx': `${HEAD}import { titleOf } from './mode'
export const one = 1, Mode = 'dark'
export function App() { return <Text>{Mode}{one}{titleOf({ title: 'x' })}</Text> }`,
    },
    types: both({ 'mode.tsx': ['Mode'], 'App.tsx': [] }),
  },
  'types that a file reads through a file that a barrel passes on, and through an import in their place': {
    files: {
      'lists/rows.ts': `export interface Row { title: string }`,
      'lists/index.ts': `export * as rows from './rows'
import type * as modes from '../modes'
export type { modes }`,
      'modes.ts': `export interface Mode { title: string }
export interface Side { title: string }
export const Mode = 'dark'`,
      'App.tsx': `${HEAD}import type { modes, rows } from './lists'
const titleOf = (row: rows.Row): string => row.title
const modeOf = (mode: modes.Mode): string => mode.title
const sideOf = (side: import('./modes').Side): string => side.title
export function App() { return <Text>{titleOf({ title: 'x' })}{modeOf({ title: 'y' })}{sideOf({ title: 'z' })}</Text> }`,
    },
    types: both({ 'App.tsx': ['Mode', 'Row', 'Side'] }),
  },
  'a parameter with the name of a namespace import': {
    files: {
      'modes.ts': `export type Mode = 'light' | 'dark'
export const Mode: Mode = 'dark'
export interface Row { title: string }`,
      'App.tsx': `${HEAD}import type * as modes from './modes'
const modeOf = (modes: { Mode: string; at: string }): string => modes.Mode + modes.at
const titleOf = (row: modes.Row): string => row.title
export function App() { return <Text>{modeOf({ Mode: 'x', at: 'y' })}{titleOf({ title: 'z' })}</Text> }`,
    },
    types: both({ 'App.tsx': ['ModeOfModesType', 'Row'] }),
  },
  'a hook of another file, with a type that this file has too': {
    files: {
      'useRow.tsx': `${HEAD}interface Row { title: string }
export function useRow() { const r = signal<Row>({ title: 'x' }); return r }`,
      'App.tsx': `${HEAD}import { useRow } from './useRow'
interface Row { n: number }
export function App() { const r = useRow(); const s = signal<Row>({ n: 1 }); return <Text>{r().title}{s().n}</Text> }`,
    },
    types: both({ 'useRow.tsx': ['Row_useRow'], 'App.tsx': ['Row_App'] }),
  },
}

/** The same types for both targets. */
function both(types: Record<string, string[]>): Record<Target, Record<string, string[]>> {
  return { swift: types, kotlin: types }
}

describe('each type of an app has one native name', () => {
  describe.each(Object.entries(APPS))('%s', (_, { files, types }) => {
    it.each(TARGETS)('%s declares each type once, and has nothing to say', (target) => {
      const out = compile(files, target)
      expect(Object.values(out).flatMap(({ warnings }) => warnings)).toEqual([])
      expect(Object.fromEntries(Object.entries(out).map(([file, { code }]) => [file, typesIn(code).sort()]))).toEqual(types[target])
      // Native code has no `models.Row`.
      for (const { code } of Object.values(out)) expect(code).not.toMatch(/\b(?:models|All)\./)
    })

    it.runIf(isSwiftcAvailable())('swiftc compiles its files together', () => {
      const v = validateSwiftFilesWithStubs(Object.values(compile(files, 'swift')).map(({ code }) => code))
      expect(v.ok, v.error).toBe(true)
    }, 180_000)

    it.runIf(isKotlincAvailable())('kotlinc compiles its files together', async () => {
      const v = await validateKotlinFiles(Object.values(compile(files, 'kotlin')).map(({ code }) => code))
      expect(v.ok, v.error).toBe(true)
    }, 180_000)
  })

  it('the code says which name a type has, and a message has the one in the file', () => {
    const files = {
      'A.tsx': `${HEAD}type Mode$ = 'a' | 'b'\nconst show = (mode: Mode$): string => mode\nexport function A() { return <Text>{show('c' as Mode$)}</Text> }`,
    }
    for (const target of TARGETS) {
      const { code, warnings } = compile(files, target)['A.tsx']!
      expect(code).toContain('// Pyreon: `Mode$` → `Mode_`:')
      expect(warnings.join('\n')).toContain('Mode$')
      expect(warnings.join('\n')).not.toContain('Mode_')
    }
  })

  it('a constant that gives way to a type takes no name of another constant', () => {
    const files = {
      'A.tsx': `${HEAD}type Mode = 'a' | 'b'\nconst ModeValue = 1\nconst Mode: Mode = 'a'\nexport function A() { const m = signal<Mode>(Mode); return <Text>{m()}{ModeValue}</Text> }`,
    }
    for (const target of TARGETS) {
      const { code, warnings } = compile(files, target)['A.tsx']!
      expect(typesIn(code)).toEqual(['Mode'])
      expect(code).toMatch(/(?:let|val) ModeValue2\b/)
      expect(code).toMatch(/(?:let|val) ModeValue\b/)
      expect(warnings).toEqual([])
    }
  })

  it('a message has the name that a constant has in its file', () => {
    const files = {
      'mode.tsx': `export type Mode = 'a' | 'b'\nexport const Mode: Mode = 'a'`,
      'A.tsx': `${HEAD}import { Mode as First } from './mode'\nexport function A() { return <Text>{First}</Text> }`,
    }
    for (const target of TARGETS) {
      expect(() => compile(files, target)).toThrow('under its declared name `Mode`')
      expect(() => compile(files, target)).not.toThrow('ModeValue')
    }
  })

  it('a message names an element beside a type of its name by the name it has', () => {
    const files = {
      'models.ts': `export interface Image { title: string }`,
      'A.tsx': `import { Image } from '@pyreon/primitives'\nimport type { Image as Photo } from './models'\nexport const titleOf = (photo: Photo): string => photo.title\nexport function A() { return <Image src="/a.png" alt="a" /> }`,
    }
    for (const target of TARGETS) expect(compile(files, target)['A.tsx']!.warnings).toEqual([expect.stringMatching(/^<Image src="\/a\.png">/)])
  })

  it('a file compiled alone, from memory, has its own types', () => {
    for (const target of TARGETS) {
      for (const [build, name] of [
        [{}, 'input'],
        [{ filename: '/not/on/disk/App.tsx', compiledModules: ['/not/on/disk/App.tsx'] }, 'App'],
      ] as const) {
        const r = transformOrRefusal(APPS['two names of one file that only differ in such a character']!.files['App.tsx']!, { target, ...build })
        expect(typesIn(r.code!).sort()).toEqual(['Book_', `Book_${name}`].sort())
      }
    }
  })
})

// ─── Any app ─────────────────────────────────────────────────────────────────

/** A stream of numbers that a seed decides. */
function random(seed: number): (below: number) => number {
  let state = seed

  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648

    return Math.floor((state / 2_147_483_648) * below)
  }
}

const NAMES = ['Row', 'Row$', 'Row_', 'Row_b', 'open', 'val', 'Ítem', 'Card']

/**
 * A file that passes an element of a package and one of the types of `exports` on, and one that reads the type, with that
 * element, one of the package itself or none, and no `as`.
 */
function barrelAndReader(files: Files, exports: ReadonlyMap<string, string[]>, next: (below: number) => number): void {
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!
  const element = pick(['Row', 'Card'])
  const from = pick(['a', 'b', 'c'])
  const type: string | undefined = pick(exports.get(from)!)
  const lines = [`export { ${pick([element, `Text as ${element}`])} } from '@pyreon/coolgrid'`]
  if (type !== undefined) lines.push(...pick([[`export type { ${type} as Entry } from './${from}'`], [`import type { ${type} as Entry } from './${from}'`, 'export type { Entry }']]))
  files['/app/d.tsx'] = `${(next(2) === 0 ? lines : lines.reverse()).join('\n')}\n`
  const beside = pick([`import { ${element} } from './d'\n`, `import { ${pick(['Row', 'Card'])} } from '@pyreon/coolgrid'\n`, ''])
  files['/app/e.tsx'] = `${beside}${type === undefined ? '' : "import type { Entry } from './d'\nexport const useEntry = (x: Entry): Entry[] => [x]\n"}`
}

/** Three files that declare, import and pass on types under a few names that get in each other's way, a barrel, and a file that reads from it. */
function anyApp(seed: number): Files {
  const next = random(seed)
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!
  const files: Files = {}
  const exports = new Map<string, string[]>()
  const withCard = pick(['a', 'b', 'c', ''])
  for (const file of ['a', 'b', 'c']) {
    const lines: string[] = []
    const own: string[] = []
    const out: string[] = []
    const taken = new Set<string>()
    for (const name of ['Row', 'Card']) {
      if (next(5) > 0) continue
      taken.add(name)
      lines.push(`import { ${pick([name, `Text as ${name}`])} } from '@pyreon/coolgrid'`)
    }
    for (const [from, names] of exports) {
      for (const name of names) {
        const local = next(2) === 0 ? name : `${pick(NAMES)}`
        if (taken.has(local) || next(3) === 0) continue
        taken.add(local)
        lines.push(`import ${pick(['type { ', '{ type ', '{ '])}${name === local ? name : `${name} as ${local}`} } from './${from}'`)
        lines.push(`export const use${lines.length} = (x: ${local}): ${local}[] => [x]`)
      }
      if (next(2) === 0 && names.length > 0 && !out.includes('Passed')) {
        lines.push(`export ${pick(['', 'type '])}{ ${names[0]} as Passed } from './${from}'`)
        out.push('Passed')
      }
    }
    for (const name of new Set(Array.from({ length: 3 }, () => pick(NAMES)))) {
      if (taken.has(name)) continue
      taken.add(name)
      own.push(name)
      const isExported = next(2) === 0
      if (isExported) out.push(name)
      lines.push(`${isExported ? 'export ' : ''}${pick([`interface ${name} { ${file}: string }`, `type ${name} = { ${file}: number }`, `enum ${name} { ${file} = '${file}' }`])}`)
    }
    if (!taken.has('Card') && file === withCard) lines.push('export function Card() { return null }')
    files[`/app/${file}.tsx`] = `${lines.join('\n')}\n`
    exports.set(file, out)
  }
  barrelAndReader(files, exports, next)

  return files
}

/** The names that the lists of `code` import or export. */
const listedIn = (code: string, how: 'import' | 'export', from = ''): string[] =>
  [...code.matchAll(new RegExp(`^${how} (?:type )?\\{ ([^}]*) \\}.*${from}`, 'gm'))]
    .flatMap((m) => m[1]!.split(', '))
    .map((part) => part.split(' as ').at(-1)!.replace(/^type /, ''))

describe('in any app', () => {
  it.each(TARGETS)('%s: no two declarations share a name, each is a native one, and each import finds its type', (target) => {
    let renamed = 0
    for (let seed = 1; seed <= 400; seed++) {
      const files = anyApp(seed)
      const index = createModuleIndex({ readModule: (path) => files[path], compiledModules: Object.keys(files) })
      const after = Object.fromEntries(
        Object.entries(files).map(([path, source]) => {
          const typed = withNativeTypeNames(source, path, typeNamesOfApp(source, path, target, index), index)
          if (typed !== undefined) renamed++

          return [path, typed?.code ?? source]
        }),
      )
      const shown = JSON.stringify({ seed, files, after }, null, 1)
      const declared = Object.entries(after).flatMap(([path, code]) => [...code.matchAll(/^(?:export )?(?:interface|type|enum|function) ([^\s({]+)/gm)].map((m) => ({ path, name: m[1]! })))
      expect(new Set(declared.map(({ name }) => name)).size, shown).toBe(declared.length)
      for (const { name } of declared) expect(target === 'swift' ? swiftIdent(name) : kotlinIdent(name), shown).toBe(name)
      for (const [path, code] of Object.entries(after)) {
        const names = [...listedIn(code, 'import'), ...declared.filter((d) => d.path === path).map(({ name }) => name)]
        expect(new Set(names).size, `${path}: a name comes twice\n${shown}`).toBe(names.length)
        const exported = [...listedIn(code, 'export'), ...[...code.matchAll(/^export (?:interface|type|enum|function|const) ([^\s({:]+)/gm)].map((m) => m[1]!)]
        expect(new Set(exported).size, `${path}: an export comes twice\n${shown}`).toBe(exported.length)
      }
      const again = createModuleIndex({ readModule: (path) => after[path], compiledModules: Object.keys(after) })
      const view = { key: 'after', rewrite: (source: string) => source, written: (name: string) => name, spelled: (name: string) => name, isRuntime: false }
      for (const [path, code] of Object.entries(after)) {
        for (const [, clause, from] of code.matchAll(/^(?:import|export) (?:type )?\{ ([^}]*) \} from '\.\/(\w)'/gm)) {
          for (const part of clause!.split(', ').filter((text) => text !== '')) {
            const name = part.replace(/^type /, '')
            if (listedIn(after[`/app/${from}.tsx`]!, 'export', '@pyreon/coolgrid').includes(name)) continue
            const home = again.resolveExport(`/app/${from}.tsx`, name, view)
            expect(home, `${path}: ${part}\n${shown}`).not.toHaveProperty('reason')
            expect(declared, `${path}: ${part}\n${shown}`).toContainEqual({ path: (home as { path: string }).path, name })
          }
        }
      }
    }
    expect(renamed).toBeGreaterThan(400)
  })
})
