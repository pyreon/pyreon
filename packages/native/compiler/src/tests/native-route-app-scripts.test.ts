// Which scripts belong to an app, and how much work it is to find what a page can run in a large one.
import { afterEach, describe, expect, it } from 'vitest'
import { Follower } from '../route-follow'
import { compileApp, withPage, type Files } from './route-app'

const THROWS = "{ check: () => { throw new Error('no') } }"
/** The page calls `check` of something the source does not say, so any `check` of the app can be it. */
const PAGE = withPage('run(rules)', 'let rules: any\nexport function run(all: any) { all.check() }')

const refuses = (more: Files, others = Object.keys(more)): boolean => {
  try {
    compileApp(PAGE, 'swift', more, others)

    return false
  } catch (error) {
    expect(String(error)).toMatch(/cannot be lowered to iOS\/Android/)

    return true
  }
}

describe('a script that the build does not compile is part of the app', () => {
  const parts: Record<string, Files> = {
    'when it imports a file of the app': { '/app/main.ts': `import { App } from './App'\nexport const rules = ${THROWS}\nrules.x = App` },
    'when it imports one and a module of Node: a server': { '/app/server.ts': `import { createServer } from 'node:http'\nimport { App } from './App'\nexport const rules = ${THROWS}\ncreateServer(App)` },
    'when both import a package': { '/app/setup.ts': `import { effect } from '@pyreon/reactivity'\nexport const rules = ${THROWS}\neffect(() => rules)` },
    'when both import a package, by another path of it': { '/app/setup.ts': `import { on } from '@pyreon/reactivity/debug'\nexport const rules = ${THROWS}\non(rules)` },
    'when it names something global': { '/app/setup.ts': `export const rules = ${THROWS}\nwindow.rules = rules` },
    'when it adds to what the language has': { '/app/setup.ts': `Array.prototype.check = () => { throw new Error('no') }` },
    'when it adds to it under another name': { '/app/setup.ts': `const lists = Array\nlists.prototype.check = () => { throw new Error('no') }` },
    'when it defines something on a prototype': { '/app/setup.ts': `export const rules = ${THROWS}\nObject.defineProperty(Object.prototype, 'check', { value: rules.check })` },
    'when it imports a module that only the bundler knows': { '/app/entry.ts': `import routes from 'virtual:routes'\nexport const rules = ${THROWS}\nroutes.push(rules)` },
    'when it imports a file that is not there': { '/app/entry.ts': `import { start } from './start'\nexport const rules = ${THROWS}\nstart(rules)` },
    'when a script that is part of it imports it': { '/app/main.ts': "import { App } from './App'\nimport { rules } from './rules'\nrules.x = App", '/app/rules.ts': `export const rules = ${THROWS}` },
    'when it imports what a script that is part of it imports': { '/app/bus.ts': 'export const bus: any = {}', '/app/main.ts': "import { App } from './App'\nimport { bus } from './bus'\nbus.app = App", '/app/setup.ts': `import { bus } from './bus'\nbus.rules = ${THROWS}` },
    'when a script that is part of it imports the same package': {
      '/app/rules.ts': `import { register } from 'shared'\nexport const rules = ${THROWS}\nregister(rules)`,
      '/app/setup.ts': "import { effect } from '@pyreon/reactivity'\nimport { registered } from 'shared'\neffect(() => registered())",
    },
    'when scripts that import each other name something global': { '/app/a.ts': `import { b } from './b'\nexport const rules = ${THROWS}\nwindow.b = b`, '/app/b.ts': "import { rules } from './a'\nexport const b = () => rules" },
    'when it imports a file of the app by a name of the bundler': { '/app/setup.ts': `import { App } from '@app/App'\nexport const rules = ${THROWS}\nrules.x = App` },
    'when it does so from the root of the sources': { '/app/setup.ts': `import { App } from 'app/App.tsx'\nexport const rules = ${THROWS}\nrules.x = App` },
    'when a file of the app imports it by such a name': { '/app/main.ts': "import { App } from './App'\nimport { rules } from '@app/checks/rules'\nrules.x = App", '/app/checks/rules.ts': `export const rules = ${THROWS}` },
    'when a file of the app imports its folder by such a name': { '/app/main.ts': "import { App } from './App'\nimport { rules } from '@app/checks'\nrules.x = App", '/app/checks/index.ts': `export const rules = ${THROWS}` },
    'when a file of the app takes modules by a pattern': { '/app/main.ts': "import { App } from './App'\nexport const all: any = import.meta.glob('./rules/*.ts', { eager: true })\nall.x = App", '/app/rules/one.ts': `export const rules = ${THROWS}` },
    'when a file of the app imports a module by a name only known at run time': { '/app/main.ts': "import { App } from './App'\nexport const load = (name: string) => import(`./rules/${name}.ts`)\nexport const app = App", '/app/rules/one.ts': `export const rules = ${THROWS}` },
  }
  for (const [name, files] of Object.entries(parts)) it(name, () => expect(refuses(files)).toBe(true))
})

describe('a script is no part of the app', () => {
  const tools: Record<string, Files> = {
    'when only Node can load it': { '/app/tool.ts': `import { readFileSync } from 'node:fs'\nexport const rules = ${THROWS}\nwindow.rules = readFileSync` },
    'when what it imports needs Node': { '/app/tool.ts': `import { read } from './read'\nexport const rules = ${THROWS}\nread(rules)`, '/app/read.ts': "import { readFileSync } from 'node:fs'\nexport const read = readFileSync" },
    'when only such a tool imports it': { '/app/tool.ts': "import { writeFileSync } from 'node:fs'\nimport { rules } from './rules'\nwriteFileSync('out', rules)", '/app/rules.ts': `export const rules = ${THROWS}\nexport const here = () => window.location` },
    'when nothing connects it with the app': { '/app/names.ts': `const known = new Set(['a'])\nexport const rules = ${THROWS}\nexport const has = (o: object) => Object.prototype.hasOwnProperty.call(o, 'a') && Object.getPrototypeOf(o) === Object.prototype && structuredClone(known).size > 0` },
    'when it imports another package': { '/app/names.ts': `import { parse } from 'parser'\nexport const rules = ${THROWS}\nparse(rules)` },
    'when a file of the app takes only texts by a pattern': { '/app/main.ts': "import { App } from './App'\nexport const all: any = import.meta.glob('./texts/*.md', { eager: true })\nall.x = App", '/app/rules/one.ts': `export const rules = ${THROWS}` },
    'when it is named like a package of Pyreon that the app imports': { '/app/router.ts': `export const rules = ${THROWS}` },
  }
  for (const [name, files] of Object.entries(tools)) it(name, () => expect(refuses(files)).toBe(false))
})

describe('the search in a large app', () => {
  type Counted = 'step' | 'follow' | 'opened'
  const follower = Follower.prototype as unknown as Record<Counted, (...args: unknown[]) => void>
  const { step, follow, opened } = follower
  const { stackTraceLimit } = Error
  afterEach(() => {
    Object.assign(follower, { step, follow, opened })
    Error.stackTraceLimit = stackTraceLimit
  })

  const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i)
  /** A function under `n` names, each given to the next. */
  const names = (n: number): string => `const name${n} = () => {}\n${upTo(n).map((i) => `const name${n - 1 - i} = name${n - i}`).join('\n')}`
  /** A function that keeps what it is given in a list of its own, and hands something to an object that can be any. */
  const part = (i: number, first = ''): string => `export function part${i}(bus: any, f: () => void) {\n  const own: (() => unknown)[] = [${first}]\n  own.push(f)\n  bus.push(() => own.length)\n  for (const run of own) run()\n}`

  /** How often a value is looked at while `source` is compiled; `step`: the first time only, for each use. */
  const stepsOf = (source: string, counted: Counted = 'step'): number => {
    const original = follower[counted]
    let steps = 0
    follower[counted] = function (...args) {
      steps++
      original.apply(this, args)
    }
    compileApp(source, 'swift')
    follower[counted] = original

    return steps
  }

  const apps: Record<string, readonly [source: (n: number) => string, counted?: Counted]> = {
    'functions that each keep something': [(n) => withPage(upTo(n).map((i) => `part${i}(bus, () => {})`).join('\n  '), `let bus: any\n${upTo(n).map((i) => part(i)).join('\n')}`)],
    'functions that each give something to an object that can be any': [(n) => withPage(upTo(n).map((i) => `part${i}(bus, () => {})`).join('\n  '), `let bus: any\n${upTo(n).map((i) => part(i, `() => ${i}`)).join('\n')}`), 'follow'],
    'lists of one function that hold the same': [
      (n) => withPage('start()', `${names(n)}\nfunction start() {\n${upTo(n).map((i) => `  const all${i} = [() => ${i}]\n  all${i}.push(name0)\n  for (const run of all${i}) run()`).join('\n')}\n}`),
    ],
    'functions that keep what a list of the file holds': [
      (n) => withPage(`for (const run of all) run()\n  ${upTo(n).map((i) => `part${i}()`).join('\n  ')}`, `${names(n)}\nconst all: (() => void)[] = [() => {}]\nall.push(name0)\n${upTo(n).map((i) => `function part${i}() {\n  const own = [() => ${i}]\n  own.push(name0)\n  for (const run of own) run()\n}`).join('\n')}`),
    ],
  }
  for (const [name, [source, counted]] of Object.entries(apps)) {
    it(`takes steps in proportion to the size of the app: ${name}`, () => {
      const [small, large] = [stepsOf(source(20), counted), stepsOf(source(80), counted)]
      expect(small).toBeGreaterThan(20)
      expect(large / small, `${small} and ${large} steps`).toBeLessThan(5)
    })
  }

  // A chain of calls as long as an app can make it would not fit on the stack.
  it('does not go deeper for a longer chain of calls', () => {
    const depthOf = (n: number): number => {
      let depth = 0
      Error.stackTraceLimit = Infinity
      follower.opened = function (...args) {
        depth = Math.max(depth, new Error('here').stack!.split('\n').length)
        opened.apply(this, args)
      }
      const chain = upTo(n).map((i) => `const make${i} = (f: unknown) => ({ f, next: make${i + 1}(f) })`).join('\n')
      compileApp(withPage('bus.open()', `import { track } from 'reports'\nlet bus: any\n${chain}\nconst make${n} = (f: unknown) => f\nexport const tracked = track(make0(1))`), 'swift')

      return depth
    }
    const [short, long] = [depthOf(20), depthOf(80)]
    expect(short).toBeGreaterThan(5)
    expect(long - short, `${short} and ${long} calls deep`).toBeLessThan(10)
  })

  // The search of the whole file gives up then, and its statements are searched one by one.
  it('finds what ends the page when the file is too large for one search', () => {
    const file = (statement: string): string => withPage(statement, `let bus: any\n${upTo(1500).map((i) => part(i, `() => ${i}`)).join('\n')}\n${upTo(1500).map((i) => `part${i}(bus, () => {})`).join('\n')}`)
    expect(stepsOf(file('bus.open()'))).toBeGreaterThan(10_000)
    expect(() => compileApp(file("if (bus.locked) throw new Error('no')"), 'swift')).toThrow(/`throw` in a component's body/)
  })
})
