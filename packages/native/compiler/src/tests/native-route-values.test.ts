// What an expression of the app stands for (`route-value.ts`), and which calls give a function its parameter
// (`route-calls.ts`): one row for each way the source can write it. `OWN` is a function that leaves the page, or one
// that does not; the app is refused with the first and compiles with the second, on both targets.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { compileApp, TARGETS, withLoader, type Files } from './route-app'

const IMPORT = "import { need, user } from './api'\nconst calm = () => 1\nconst key: string = String(user())\n"
/** Members of the same names that leave the page: they count as soon as the search does not know what is called. */
const OTHERS = 'export const others: any = { go: need, leave: need, reset: need }\n'
const LEAVES = /cannot be lowered to iOS\/Android: it can end with `redirect\(\)`/

type Rows = Readonly<Record<string, readonly [loader: string, top: string, more?: Files]>>

const given = (text: string, own: string): string => text.replaceAll('OWN', own)
const filesOf = (more: Files | undefined, own: string): Files => Object.fromEntries(Object.entries(more ?? {}).map(([path, text]) => [path, given(text, own)]))

function bothWays(rows: Rows, head = IMPORT): void {
  for (const [label, [loader, top, more]] of Object.entries(rows)) {
    const compile = (own: string, target: (typeof TARGETS)[number]): string => compileApp(withLoader(given(loader, own), head + given(top, own)), target, filesOf(more, own))
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compile('need', target)).toThrow(LEAVES)
      expect(() => compile('calm', target)).not.toThrow()
    })
  }
}

describe('a value is followed to what the source says it is', () => {
  bothWays({
    'a member of a file that `import()` gives': ['async () => { const all = await import(\'./rules\'); return all.go() }', '', { '/app/rules.ts': "import { need } from './api'\nconst calm = () => 1\nexport const go = () => OWN()" }],
    'what a generator gives next': ['() => (all().next().value as any)()', 'function* all() { yield OWN }'],
    'what a function gives for a template': ['() => tag`a`()', 'const tag = (_: any) => OWN'],
    'a member of a store': ['() => useKit().store.go()', "import { defineStore } from '@pyreon/store'\nconst useKit = defineStore('kit', () => ({ go: () => OWN() }))"],
  }, IMPORT + OTHERS)
})

describe('what `import()` gives a function through `then` is the module', () => {
  // `other` leaves the page in every row, and only counts where the module is used as a whole.
  const RULES: Files = { '/app/rules.ts': "import { need } from './api'\nconst calm = () => 1\nexport const go = () => OWN()\nexport const other = () => { need() }" }
  bothWays({
    'a member of it': ["() => import('./rules').then((m) => m.go())", '', RULES],
    'a member that a pattern takes': ["() => import('./rules').then(({ go }) => go())", '', RULES],
    'a member that a pattern renames': ["() => import('./rules').then(({ go: start }) => start())", '', RULES],
    'before another step': ["() => import('./rules').then((m) => m.go()).then((n) => n)", '', RULES],
    'a promise in a variable': ["async () => { const rules = import('./rules'); return rules.then((m) => m.go()) }", '', RULES],
    'a member that is given on': ["async () => { const go = await import('./rules').then((m) => m.go); return go() }", '', RULES],
    'a member that a package gets': ["() => run(() => import('./rules').then((m) => m.go))", "import { run } from 'runner'", RULES],
    'a member of a file that gives those of another': ["() => import('./all').then((m) => m.go())", '', { ...RULES, '/app/all.ts': "export * from './rules'" }],
    'of a file that exports `then`': ["() => import('./later').then((m: any) => m.go())", '', { '/app/later.ts': "import { need } from './api'\nconst calm = () => 1\nexport const then = (done: any) => done({ go: () => OWN() })" }],
  })

  // What the file puts into it later counts too, as for a member read by its name.
  const FILLED: Files = { '/app/rules.ts': "import { signal } from '@pyreon/reactivity'\nimport { need } from './api'\nconst calm = () => 1\nexport const list: any[] = []\nlist.push(OWN)\nexport const kit: any = { go: () => 1 }\nkit[String(1)] = OWN\nexport const current: any = signal(null)\ncurrent.set(OWN)" }
  bothWays({
    'a list that a pattern takes': ["() => import('./rules').then(({ list }) => { for (const act of list) act() })", '', FILLED],
    'an object that a pattern takes': ["() => import('./rules').then(({ kit }) => kit[String(2)]())", '', FILLED],
    'a signal that a pattern takes': ["() => import('./rules').then(({ current }) => current()())", '', FILLED],
    'a list that a pattern takes from what `await` gives': ["async () => { const { list } = await import('./rules'); for (const act of list) act(); return 1 }", '', FILLED],
  })

  it.each([
    ['is handed on', "() => import('./rules').then((m) => start(m))", 'const start = (m: any) => m.other()'],
    ['goes to a package', "() => import('./rules').then((m) => run(m))", "import { run } from 'runner'"],
    ['is given back', "async () => (await import('./rules').then((m) => m)).other()", ''],
    ['goes to a named function', "() => import('./rules').then(start)", 'const start = (m: any) => m.other()'],
    ['is the rest of a pattern', "() => import('./rules').then(({ go, ...more }) => more.other(go))", ''],
    ['is one of all arguments', "() => import('./rules').then(function () { return arguments[0].other() })", ''],
    ['is read under a key only known at run time', "() => import('./rules').then((m: any) => m[key]())", ''],
    ['comes after `finally`', "async () => (await import('./rules').finally(() => 1)).other()", ''],
    ['is in a parameter that is set', "() => import('./rules').then((m: any) => { m = second; return m.go() })", 'const second = { go: () => need() }'],
  ])('the whole module counts when it %s', (_, loader, top) => {
    for (const target of TARGETS) expect(() => compileApp(withLoader(loader, IMPORT + top), target, filesOf(RULES, 'calm')), target).toThrow(LEAVES)
  })

  it.each(TARGETS)('a module or an export that is not there is named (%s)', (target) => {
    const compile = (loader: string): string => compileApp(withLoader(loader, IMPORT), target, { '/app/rules.ts': 'export const go = () => 1' })
    expect(() => compile("() => import('./rules').then((m: any) => m.gone())")).toThrow(/`m\.gone` cannot be read: '\/app\/rules\.ts' exports nothing named `gone`/)
    expect(() => compile("() => import('./gone').then((m: any) => m.go())")).toThrow(/`import\('\.\/gone'\)` cannot be read/)
  })
})

describe('a value that a pattern or a function sets is followed', () => {
  bothWays({
    'what an instance of a function has': ['() => new (Kit as any)().go()', 'function Kit(this: any) { this.go = OWN }'],
    'the default in a pattern': ['() => go()', 'const { go = OWN }: any = {}'],
    'the default in a pattern, for another name': ['() => leave()', 'const { go: leave = OWN }: any = {}'],
    'a pattern in a pattern': ['() => go()', 'const { inner: { go } }: any = { inner: { go: OWN } }'],
    'a pattern in a pattern, with a default': ['() => go()', 'const { inner: { go = OWN } }: any = { inner: {} }'],
    'beside a key only known at run time': ['() => go()', 'const { [key]: other, go }: any = { a: 1, go: OWN }\nexport const kept = other'],
    'a parameter after one whose rest is taken': ['() => start({}, { go: OWN })', 'function start({ ...more }: any, { go }: any) { go(more) }'],
    'a parameter that is a pattern with a default': ['() => start({ go: OWN })', 'const start = ({ go }: any = {}) => go()'],
  })
})

describe('a function that a list has can be called with anything', () => {
  // `setup` keeps what it is given; only the last line of the app gives it OWN, and does not name it.
  const bus = (exported: string): Files => ({ '/app/bus.ts': `let late: any = () => 1\nconst setup = (run: any) => { late = () => run() }\nexport const go = () => late()\n${exported}` })
  const FIRE = 'const held: any[] = [listen]\nexport const one = held[key]\nexport const fire = (pick: any) => pick(held)(OWN)'
  bothWays({
    'under the name of its export': ['async () => { go(); return 1 }', `import { go, listen } from './bus'\n${FIRE}`, bus('export { setup as listen }')],
    'under a name that is a text': ['async () => { go(); return 1 }', `import { go, 'to listen' as listen } from './bus'\n${FIRE}`, bus("export { setup as 'to listen' }")],
    'as the default of a file': ['async () => { go(); return 1 }', `import listen, { go } from './bus'\n${FIRE}`, bus('export default setup')],
    'as a function that is the default of a file': ['async () => { go(); return 1 }', `import listen, { go } from './bus'\n${FIRE}`, { '/app/bus.ts': 'let late: any = () => 1\nexport default function setup(run: any) { late = () => run() }\nexport const go = () => late()' }],
    'without a name': ['async () => { go(); return 1 }', `import listen, { go } from './bus'\nexport const fire = (pick: any) => pick([listen])(OWN)`, { '/app/bus.ts': 'let late: any = () => 1\nexport default (run: any) => { late = () => run() }\nexport const go = () => late()' }],
    'under the name a pattern gives it': ['async () => { go(); return 1 }', `import { go, all } from './bus'\nconst { setup: listen, [key]: other, ...more }: any = all\nexport const rest = [more, other]\n${FIRE}`, bus('export const all = { setup }')],
    'a member, under the name a pattern gives it': ['async () => { go(); return 1 }', `import { go, all } from './bus'\nconst { setup: listen }: any = all\n${FIRE}`, { '/app/bus.ts': 'let late: any = () => 1\nexport const all: any = { setup: (run: any) => { late = () => run() } }\nexport const go = () => late()' }],
    'one that is called where it is written': ['async () => { late(); return 1 }', 'let late: any = () => 1;\n(function (run: any) { late = () => run() })(OWN)'],
  })
})

describe('what a list or an object is given counts for what holds it', () => {
  bothWays({
    'a list in a map': ["() => { for (const act of kinds.get('a')) act() }", "const kinds: any = new Map()\nfunction on(name: string, act: any) { if (!kinds.has(name)) kinds.set(name, []); kinds.get(name).push(act) }\non('a', OWN)"],
    'a list that a method gives': ['() => { for (const act of kinds[key]()) act() }', 'const list: any[] = []\nconst kinds: any = { all: () => list }\nkinds[key]().push(OWN)'],
    'by a function that copies': ['() => kit.go()', 'const kit: any = { go: () => 1 }\nconst copy = (to: any, from: Record<string, () => unknown>) => { for (const name of Object.keys(from)) to[name] = from[name] }\ncopy(kit, { go: OWN })'],
    'by a method that copies': ['() => kit.go()', 'const kit: any = { go: () => 1 }\nconst tools = { copy(to: any, from: Record<string, () => unknown>) { for (const name of Object.keys(from)) to[name] = from[name] } }\ntools.copy(kit, { go: OWN })'],
  })
})

describe('compiles', () => {
  it.each(TARGETS)('what holds no function (%s)', (target) => {
    const calm: Rows = {
      'a member of a class without a value': ['() => (Kit as any).go?.()', 'class Kit { static go: any }'],
      'an object that is given numbers': ['() => sizes.go()', 'const sizes: any = { go: () => 1 }\nsizes[key] = 1'],
      'an object, and a function that is given one that is not known': ['() => kit.go()', 'const kit: any = { go: () => 1 }\nconst put = (to: any, f: any) => { to[key] = f }\nexport const each = (all: any) => put(all.last, need)'],
      'a part of a store that the package makes': ['async () => { useKit().reset(); return 1 }', "import { defineStore } from '@pyreon/store'\nconst useKit = defineStore('kit', () => ({ size: 1 }))"],
      'an export of a package under a key only known at run time': ['() => { const act = (all as any)[key]; return [act] }', "import * as all from 'runner'"],
    }
    for (const [label, [loader, top, more]] of Object.entries(calm)) expect(() => compileApp(withLoader(loader, IMPORT + OTHERS + top), target, more), label).not.toThrow()
  })
})

// A file that is compiled without the others: what another file can name can be given something there.
describe.each(TARGETS)('a function that keeps what it is given, in a file that is compiled alone (%s)', (target) => {
  const alone = (rest: string): string => transform(withLoader('async () => { late(); return 1 }', `let late: any = () => 1\n${rest}`), { target, filename: '/app/App.tsx' }).code

  it.each([
    ['its own file calls it and no other can', 'function setup(run: any) { late = () => run() }\nsetup(() => 2)\nexport const size = 1\nexport { size as width }'],
    ['the same, as a constant', 'const setup = (run: any) => { late = () => run() }\nsetup(() => 2)'],
  ])('compiles when %s', (_, rest) => expect(() => alone(rest)).not.toThrow())

  it.each([
    ['its declaration is exported', 'export function setup(run: any) { late = () => run() }\nsetup(() => 2)'],
    ['its name is exported', 'const setup = (run: any) => { late = () => run() }\nsetup(() => 2)\nexport { setup }'],
    ['it is the default', 'function setup(run: any) { late = () => run() }\nsetup(() => 2)\nexport default setup'],
    ['an object has it', 'function setup(run: any) { late = () => run() }\nsetup(() => 2)\nexport const all = { setup }'],
  ])('is refused when %s', (_, rest) => expect(() => alone(rest)).toThrow(/runs a function that is set or passed in elsewhere/))
})
