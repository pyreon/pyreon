// A function that was made by calling another one, and what the maker was given: a wrapper around a wrapper, a client made
// of a client. And the files that a build does not compile but the app has: its web entries, and those that are not there.

import { describe, expect, it } from 'vitest'
import { compileApp, NEED, TARGETS, withLoader, withPage, type Files } from './route-app'

const IMPORT = "import { run } from './wrapped'"
const LEAVES = /route "\/admin" `loader` cannot be lowered to iOS\/Android: it can end with `redirect\(\)`/

const LOGGED = `import { need, user } from './api'
export const logged = <A extends unknown[], T>(name: string, f: (...a: A) => T) => (...a: A): T => { console.log(name); return f(...a) }
const cached = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()) }
const both = (a: () => unknown, b: () => unknown) => () => { a(); return b() }
const pipe = (...all: ((x: unknown) => unknown)[]) => (x: unknown) => all.reduce((v, f) => f(v), x)
class Task { constructor(private readonly f: () => unknown) {} run() { return this.f() } }
const one = () => 1
`

/** What `run` is made of; `OWN` is a function that leaves the page, or one that does not. */
const MADE: Record<string, string> = {
  'a wrapper around a wrapper': "const inner = logged('a', OWN)\nexport const run = logged('b', inner)",
  'the same wrapper with a variable': 'export const run = cached(cached(OWN))',
  'a member, by its name': "const auth = { require: logged('a', OWN) }\nexport const run = logged('b', auth.require)",
  'the first of two': 'const x = both(OWN, one)\nexport const run = both(one, x)',
  'the second of two': 'const x = both(one, OWN)\nexport const run = both(one, x)',
  'one of a list': 'const a = pipe(String, OWN)\nexport const run = pipe(String, a)',
  'an instance in an instance': 'const a = new Task(OWN)\nconst b = new Task(() => a.run())\nexport const run = () => b.run()',
  'a wrapper in a function that is wrapped': "const inner = logged('a', OWN)\nfunction page() { inner(); return 1 }\nexport const run = logged('b', page)",
}

describe('what a wrapper was given runs where its answer is called', () => {
  for (const [label, made] of Object.entries(MADE)) {
    const file = (own: string): Files => ({ '/app/wrapped.ts': LOGGED + made.replace('OWN', own) })
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      const loads = withLoader('async () => { return await run() }', IMPORT)
      expect(() => compileApp(loads, target, file('need'))).toThrow(LEAVES)
      expect(() => compileApp(withPage('run()', IMPORT), target, file('need'))).toThrow("`redirect()` in a component's body")
      expect(() => compileApp(loads, target, file('() => 1'))).not.toThrow()
    })
  }

  it.each(TARGETS)('a wrapper that hands on what it was given, used twice (%s)', (target) => {
    const HANDS_ON = {
      'to a promise': 'export const later = (f: any) => () => Promise.resolve().then(f)',
      'to a package': "import retry from 'p-retry'\nexport const later = (f: any) => () => retry(f)",
    }
    for (const [label, later] of Object.entries(HANDS_ON)) {
      const file = (own: string): Files => ({ '/app/wrapped.ts': `${LOGGED}${later}\nexport const other = later(() => 1)\nexport const run = later(${own})` })
      expect(() => compileApp(withLoader('() => run()', IMPORT), target, file('need')), label).toThrow(LEAVES)
      expect(() => compileApp(withLoader('async () => { return await run() }', IMPORT), target, file('() => 1')), label).not.toThrow()
      const inOne: Files = { '/app/wrapped.ts': `${LOGGED}${later}\nconst inner = later(need)\nexport const run = later(inner)` }
      expect(() => compileApp(withLoader('() => run()', IMPORT), target, inOne), label).toThrow(LEAVES)
    }
  })

  // A loader waits for what it returns. A page does not: what an `async` function throws comes after it has rendered.
  it.each(TARGETS)('an `async` function ends a loader, not a page (%s)', (target) => {
    const file: Files = { '/app/wrapped.ts': `${LOGGED}async function page() { await need(); return 1 }\nexport const run = logged('b', page)` }
    expect(() => compileApp(withLoader('() => run()', IMPORT), target, file)).toThrow(LEAVES)
    expect(() => compileApp(withPage('run()', IMPORT), target, file)).not.toThrow()
  })

  it.each(TARGETS)('wrappers of three files (%s)', (target) => {
    const more: Files = {
      '/app/log.ts': LOGGED,
      '/app/auth.ts': "import { logged } from './log'\nimport { need } from './api'\nexport const requireUser = logged('user', need)",
      '/app/wrapped.ts': "import { logged } from './log'\nimport { requireUser } from './auth'\nexport const run = logged('items', requireUser)",
    }
    expect(() => compileApp(withLoader('() => run()', IMPORT), target, more)).toThrow(LEAVES)
  })
})

/** What the web app sets when it starts. */
const BUS: Files = {
  '/app/bus.ts': `let expired: (() => void) | undefined
export const onExpired = (f: () => void) => { expired = f }
export async function load() { const r = await fetch('/items'); if (r.status === 401) expired?.(); return r.json() }
const config: { onExpired?: () => void } = {}
export const configure = (given: { onExpired: () => void }) => { Object.assign(config, given) }
export async function loadBy() { const r = await fetch('/items'); if (r.status === 401) config.onExpired?.(); return r.json() }`,
}

const START = "import { redirect } from '@pyreon/router'\nimport { mount } from '@pyreon/runtime-dom'\nimport { configure, onExpired } from './bus'\nimport { App } from './App'\n"

describe('a web entry has no native file, and what it gives the app counts', () => {
  it.each(TARGETS)('a handler that it sets (%s)', (target) => {
    const entry = (code: string): Files => ({ ...BUS, '/app/main.ts': `${START}${code}\nmount(App, document.body)` })
    const loads = (name: string): string => withLoader(`async () => { return await ${name}() }`, `import { ${name} } from './bus'`)
    expect(() => compileApp(loads('load'), target, entry("onExpired(() => redirect('/login'))"), ['/app/main.ts'])).toThrow(LEAVES)
    expect(() => compileApp(loads('loadBy'), target, entry("configure({ onExpired: () => redirect('/login') })"), ['/app/main.ts'])).toThrow(LEAVES)
    // An entry that sets nothing, and an app without one.
    expect(() => compileApp(loads('load'), target, entry(''), ['/app/main.ts'])).not.toThrow()
    expect(() => compileApp(loads('load'), target, BUS)).not.toThrow()
  })
})

describe('a file that cannot be read is named, however it is imported', () => {
  const ROWS: Record<string, readonly [statement: string, top: string, why: string]> = {
    'behind a namespace': ['q.need()', "import * as q from './b'", "`q.need` cannot be read: '~/api' was not found"],
    'a dynamic import': ["const q = await import('~/api'); q.need()", '', "`import('~/api')` cannot be read: '~/api' was not found"],
    'a dynamic import by a variable': ['const q = await import(name); q.need()', "const name = './api'", 'cannot be read: it names a module that is only known at run time'],
    'the files of a pattern': ["const all = import.meta.glob('./steps/*.ts'); for (const step of Object.values(all)) await step()", '', 'gives modules that only the bundler knows'],
  }
  for (const [label, [statement, top, why]] of Object.entries(ROWS)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      const more: Files = { '/app/b.ts': "export * from '~/api'" }
      expect(() => compileApp(withLoader(`async () => { ${statement}; return 1 }`, top), target, more)).toThrow(why)
    })
  }

  it.each(TARGETS)('one that is imported for what it does can set a handler (%s)', (target) => {
    const loads = withLoader('async () => { return await load() }', "import './setup'\nimport { load } from './bus'")
    // Not found: what it does is unknown, so the build says what was not read.
    const missing = compileApp(loads, target, BUS)
    expect(missing).toContain("These imports were not found: './setup'")
    expect(missing).toContain('no file the compiler reads sets it')
    expect(() => compileApp(loads, target, { ...BUS, '/app/setup.ts': "console.log('here')" })).not.toThrow()
    // One with a syntax error, and an entry with one.
    const broken = "import { onExpired } from './bus'\nonExpired(() => {"
    expect(() => compileApp(loads, target, { ...BUS, '/app/setup.ts': broken })).toThrow('cannot be read: it has a syntax error')
    const alone = withLoader('async () => { return await load() }', "import { load } from './bus'")
    expect(() => compileApp(alone, target, { ...BUS, '/app/main.ts': broken }, ['/app/main.ts'])).toThrow('cannot be read: it has a syntax error')
  })

  it.each(TARGETS)('files that hold data are no code (%s)', (target) => {
    const loads = withLoader("async () => { const texts = import.meta.glob('./texts/*.json'); return Object.keys(texts) }", "import './app.css'\nimport logo from './logo.svg'\nexport const at = logo")
    expect(() => compileApp(loads, target)).not.toThrow()
  })
})

// `<T>(x: T) => x` and `<T>x` start an element in a `.tsx` file, and the parser then gives a file without code.
it.each(TARGETS)('a `.ts` file is read as TypeScript without elements (%s)', (target) => {
  const more: Files = { '/app/wrapped.ts': `${NEED}const as = <T>(x: T) => x\nconst id = <string>as('x')\nexport const run = () => { need(); return id }` }
  expect(() => compileApp(withLoader('() => run()', IMPORT), target, more)).toThrow(LEAVES)
})

/** What a package is given it can run: every function in it counts, whatever the source writes it as. */
describe('what a package is given whole is searched', () => {
  const RUN = "import { run } from 'runner'\nimport { need, user } from './api'\n"
  /** `OWN` is a function that leaves the page, or one that does not. */
  const GIVEN: Record<string, readonly [loader: string, top: string]> = {
    'the code of a `static` block': ['() => run(class { static { OWN() } })', ''],
    'the value of a member of a class, beside one without': ['() => run(class { x?: string; kept = OWN })', ''],
    'the class that a class extends': ['() => run(class extends Base { x = 1 })', 'class Base { go() { return OWN() } }'],
    'the arguments of a function': ['() => start(OWN)', 'function start(f: unknown) { return run(arguments) }'],
    'the default of a parameter': ['() => start()', 'const start = (f: unknown = OWN) => run(f)'],
    'one of two values': ["() => run(user() === '' ? OWN : null)", ''],
    'what is in a list, or spread in one': ['() => run([1, ...[OWN]])', ''],
    'what an object has spread in it': ['() => run({ size: 1, ...{ go: OWN } })', ''],
    'a variable that is set later': ['() => run(act)', 'let act: any = null\nact = OWN'],
    'a part of a template tag': ['() => run`a ${OWN}`', ''],
  }
  for (const [label, [loader, top]] of Object.entries(GIVEN)) {
    const source = (own: string): string => withLoader(loader.replace('OWN', own), RUN + top.replace('OWN', own))
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compileApp(source('need'), target)).toThrow(LEAVES)
      if (!label.startsWith('the arguments')) expect(() => compileApp(source('(() => 1)'), target)).not.toThrow()
    })
  }

  it.each(TARGETS)('every export of a file (%s)', (target) => {
    const rules = (last: string): Files => ({
      '/app/rules.ts': "export default () => 1\nexport const { size, ...more } = { size: 1 }\nexport class Keep { kept = 1 }\nconst own = () => 1\nexport { own as other }\nexport function check() { return 1 }\nexport * from './more'",
      '/app/more.ts': `import { need } from './api'\nconst calm = () => 1\nexport { ${last} as last, need as 'the user' }`.replace(last === 'calm' ? ", need as 'the user'" : '\0', ''),
    })
    const loads = withLoader('() => run(rules)', "import { run } from 'runner'\nimport * as rules from './rules'")
    expect(() => compileApp(loads, target, rules('need'))).toThrow(LEAVES)
    expect(() => compileApp(loads, target, rules('calm'))).not.toThrow()
  })
})

describe('a variable of a file has every value the file gives it', () => {
  /** `OWN` is a function that leaves the page, or one that does not. */
  const SET: Record<string, readonly [loader: string, top: string]> = {
    'by a pattern': ['() => save()', 'let save: any;\n({ save } = { save: OWN })'],
    'by the rest of a pattern': ['() => more.save()', 'let size: any, more: any;\n({ size, ...more } = { size: 1, save: OWN })'],
    'one of two': ['() => act()', "let act: any = () => 1\nact = user() === '' ? OWN : () => 1"],
    'the second when the first is not there': ['() => act()', 'let act: any = () => 1\nact = (globalThis as any).other || OWN'],
    'an instance': ['() => client.go()', 'class Client { go() { return OWN() } }\nlet client: any = null\nclient = new Client()'],
    'what a class it extends has': ['() => new B().go()', 'class A { go() { return OWN() } }\nclass B extends A { go() { return super.go() } }'],
    'one of a list that a loop takes apart': ['async () => { for (const { size, ...more } of steps as any) more.save(); return 1 }', 'const steps = [{ size: 1, save: OWN }]'],
    'what a generator gives': ['async () => { for (const f of all()) (f as any)(); return 1 }', 'function* all() { yield OWN }'],
  }
  for (const [label, [loader, top]] of Object.entries(SET)) {
    const source = (own: string): string => withLoader(loader, `import { need, user } from './api'\n${top.replace('OWN', own)}`)
    it.each(TARGETS)(`${label} (%s)`, (target) => expect(() => compileApp(source('need'), target)).toThrow(LEAVES))
  }
})
