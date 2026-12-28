// A `try` with a `catch`, or a promise with a handler, keeps what goes wrong in it from the loader. What it leaves in a
// variable is used after it, though: a module that it loads, or an answer. That use counts like any other.

import { describe, expect, it } from 'vitest'
import { compileApp, TARGETS, withLoader, type Files } from './route-app'

type Rows = Record<string, readonly [loader: string, top?: string]>

const FILES: Files = {
  '/app/api.ts': "import { redirect } from '@pyreon/router'\nexport const load = async () => [1]\nexport const leave = () => { redirect('/login') }\n",
  '/app/get.ts': "export const get = () => import('./api')\n",
  '/app/index.ts': "export * as api from './api'\n",
  '/app/data.ts': "export const items = async () => { const r = await fetch('/items'); if (!r.ok) throw new Error('no answer'); return r.json() }\n",
  '/app/pick.ts': "import { leave, load } from './api'\nexport const pick = async () => { const r = await fetch('/kind'); if (!r.ok) throw new Error('no answer'); return { leave, load } }\nexport const pickAll = async () => [leave]\n",
}

const CATCH = '} catch { return null }'
const PICK = "import { pick } from './pick'\n"
const IMPORT = "import { RUN } from './api'\n"

/** `RUN` is the export that is called after the handled code. */
const LATER: Rows = {
  'a `catch` that returns': [`async () => { let m: any; try { m = await import('./api') ${CATCH} return m.RUN() }`],
  'an empty `catch`': ["async () => { let m: any; try { m = await import('./api') } catch { } return m.RUN() }"],
  'a `catch` that reports': ["async () => { let m: any; try { m = await import('./api') } catch (e) { console.error(e) } return m?.RUN() }"],
  'a `catch` that sets the variable': ["async () => { let m: any; try { m = await import('./api') } catch { m = null } return m?.RUN() }"],
  'a `catch` and a `finally`': [`async () => { let m: any; try { m = await import('./api') ${CATCH} finally { Date.now() } return m.RUN() }`],
  'a `try` in a `try`': [`async () => { let m: any; try { try { m = await import('./api') } catch (e) { throw e } ${CATCH} return m.RUN() }`],
  'an imported module': [`() => { let m: any; try { m = api ${CATCH} return m.RUN() }`, "import * as api from './api'\n"],
  'a module in an object': [`async () => { let m: any; try { m = { api: await import('./api') } ${CATCH} return m.api.RUN() }`],
  'a module in a member': [`async () => { const box: any = {}; try { box.m = await import('./api') ${CATCH} return box.m.RUN() }`],
  'a pattern': [`async () => { let run: any; try { ({ RUN: run } = await import('./api')) ${CATCH} return run() }`],
  'a function of the loader': [`async () => { let m: any; const open = async () => { m = await import('./api') }; try { await open() ${CATCH} return m.RUN() }`],
  'a function of the loader, with `.catch`': ["async () => { let m: any; const open = async () => { m = await import('./api') }; await open().catch(() => null); return m.RUN() }"],
  'a function of the file': [`async () => { try { await open() ${CATCH} return box.m.RUN() }`, "const box: any = {}\nconst open = async () => { box.m = await import('./api') }\n"],
  'a function of the file that answers with it': [`async () => { let m: any; try { m = await get() ${CATCH} return m.RUN() }`, "const get = () => import('./api')\n"],
  'a function of another file': [`async () => { let m: any; try { m = await get() ${CATCH} return m.RUN() }`, "import { get } from './get'\n"],
  'a function with the `try` in it': ['async () => { const m: any = await open(); return m?.RUN() }', `const open = async () => { let m: any; try { m = await import('./api') ${CATCH} return m }\n`],
  'a function around a module that a `const` holds': [`async () => { let run: any; try { const m = await import('./api'); run = () => m.RUN() ${CATCH} return run() }`],
  'an export of a module that a `const` holds': [`async () => { let run: any; try { const m = await import('./api'); run = m.RUN ${CATCH} return run() }`],
  'a module that a `const` holds, read by name too': [`async () => { let kept: any; try { const m = await import('./api'); await m.load(); kept = m ${CATCH} return kept.RUN() }`],
  'a module that a `var` holds': [`async () => { try { var m: any = await import('./api') ${CATCH} return m.RUN() }`],
  'a module that another one exports': [`async () => { let m: any; try { m = (await import('./index')).api ${CATCH} return m.RUN() }`],
  'a module that another one exports, by a pattern': [`async () => { let m: any; try { const { api } = await import('./index'); m = api ${CATCH} return m.RUN() }`],
  'a module that `.then` hands on': [`async () => { let m: any; try { m = await import('./api').then((x) => x) ${CATCH} return m.RUN() }`],
  'a module that `.then` keeps': [`async () => { let m: any; try { await import('./api').then((x) => { m = x }) ${CATCH} return m.RUN() }`],
  'an export that a pattern takes': [`async () => { let run: any; try { const { RUN } = await import('./api'); run = RUN ${CATCH} return run() }`],
  'a function around an export that a pattern takes': [`async () => { let run: any; try { const { RUN } = await import('./api'); run = () => RUN() ${CATCH} return run() }`],
  'an export that `.then` hands on': [`async () => { let run: any; try { run = await import('./api').then((m) => m.RUN) ${CATCH} return run() }`],
  'an export that a pattern in `.then` hands on': [`async () => { let run: any; try { run = await import('./api').then(({ RUN }) => RUN) ${CATCH} return run() }`],
  'an export that a pattern inside `.then` hands on': [`async () => { let run: any; try { run = await import('./api').then((m) => { const { RUN } = m; return RUN }) ${CATCH} return run() }`],
  'an export that `.then` hands on in a list': [`async () => { let box: any; try { box = await import('./api').then((m) => [m.RUN]) ${CATCH} return box[0]() }`],
  'an export that `.then` hands on in an object': [`async () => { let box: any; try { box = await import('./api').then((m) => ({ go: m.RUN })) ${CATCH} return box.go() }`],
  'a function that `.map` answers': [`async () => { let all: any; try { all = [1, 2].map(() => RUN) ${CATCH} return all[0]() }`, IMPORT],
  'a function that `.map` makes': [`async () => { let all: any; try { all = [1, 2].map(() => () => RUN()) ${CATCH} return all[0]() }`, IMPORT],
  'a function that `.map` is given in a list': [`async () => { let all: any; try { all = [RUN].map((f) => f) ${CATCH} return all[0]() }`, IMPORT],
  'a function that `.filter` leaves': [`async () => { let all: any; try { all = [RUN].filter(() => true) ${CATCH} return all[0]() }`, IMPORT],
  'a function that `.reduce` starts with': [`async () => { let run: any; try { run = [1, 2].reduce((a: any) => a, RUN) ${CATCH} return run() }`, IMPORT],
  'a function that a `.map` of its own answers': [`async () => { const box = { map: (f: any) => f }; let run: any; try { run = box.map(RUN) ${CATCH} return run() }`, IMPORT],
  'a function that keeps what it is given': [`async () => { let m: any; const keep = (x: any) => { m = x }; try { keep(await import('./api')) ${CATCH} return m.RUN() }`],
  'a promise of the file': [`async () => { let m: any; try { m = await api ${CATCH} return m.RUN() }`, "const api = import('./api')\n"],
  'a member of an answer that a `const` holds': ['async () => { let run: any; try { const kit = await pick(); run = kit.RUN } catch { run = null } return run?.() }', PICK],
  'an answer that a `const` holds': ['async () => { let kit: any; try { const made = await pick(); kit = made } catch { kit = null } return kit?.RUN() }', PICK],
  'a member that a pattern takes': ['async () => { let run: any; try { const { RUN } = await pick(); run = RUN } catch { run = null } return run?.() }', PICK],
  'a member of an answer in a member': ['async () => { const box: any = {}; try { box.run = (await pick()).RUN } catch { box.run = null } return box.run?.() }', PICK],
  'an instance': [`async () => { const k = new Keep(); try { await k.open() ${CATCH} return k.m.RUN() }`, "class Keep { m: any = null; async open() { this.m = await import('./api') } }\n"],
}

const DATA = "import * as data from './data'\n"
const FAILS = "const request = async () => { const r = await fetch('/items'); if (!r.ok) throw new Error('no answer'); return r.json() }\n"
const CHECKS = `${FAILS}const check = (r: any) => { if (!r.ok) throw new Error('no answer'); return r.json() }\nconst parse = (x: any) => { if (!x) throw new Error('no item'); return x }\n`

const HANDLED: Rows = {
  'a request that fails': ['async () => { let items: any; try { items = await request() } catch { items = [] } return items }', FAILS],
  'a member of a request that fails': ['async () => { let items: any; try { items = (await request()).items } catch { items = [] } return items }', FAILS],
  'a request that fails, in a `const` of the block': ['async () => { let items: any; try { const answer = await request(); items = answer } catch { items = [] } return items }', FAILS],
  'a member of a request that fails, in a `const` of the block': ['async () => { let items: any; try { const answer = await request(); items = answer.items } catch { items = [] } return items }', FAILS],
  'a request that fails, by a pattern': ['async () => { let items: any; try { const { items: all } = await request(); items = all } catch { items = [] } return items }', FAILS],
  'a request that fails, checked first': ['async () => { let items: any; try { const answer = await request(); if (answer.ok) items = answer.items } catch { items = [] } return { items } }', FAILS],
  'a request that fails, in a list': ['async () => { let items: any[]; try { items = [...(await request()).items] } catch { items = [] } return items }', FAILS],
  'a request that fails, in a member': ['async () => { const state: any = {}; try { state.items = (await request()).items } catch { state.items = [] } return state }', FAILS],
  'a request of a module, and a member of its name': ["async () => { let r: any; try { r = await data.items() } catch { r = {} } return r.items }", DATA],
  'a request of a loaded module, and a member of its name': ["async () => { let r: any; try { r = await (await import('./data')).items() } catch { r = {} } return r.items }"],
  'a request of a loaded module in a `const`, and a member of its name': ["async () => { let r: any; try { const m = await import('./data'); r = await m.items() } catch { r = {} } return r.items }"],
  'a request that a pattern takes, and a member of its name': ["async () => { let r: any; try { const { items } = await import('./data'); r = await items() } catch { r = {} } return r.items }"],
  'a request after `.then`, and a member of its name': ["async () => { let r: any; try { r = await import('./data').then((m) => m.items()) } catch { r = {} } return r.items }"],
  'a request of a module, and a member of its name of another answer': ["async () => { let r: any; try { r = await data.items() } catch { r = null } const all = await fetch('/all').then((x) => x.json()); return r ?? all.items }", DATA],
  'a request whose answer `.then` checks': ["async () => { let r: any; try { r = await fetch('/items').then((x) => { if (!x.ok) throw new Error('no answer'); return x.json() }) } catch { r = [] } return r }"],
  'a request whose answer a function checks': ["async () => { let r: any; try { r = await fetch('/items').then(check) } catch { r = [] } return r }", CHECKS],
  'a member of a request whose answer a function checks': ["async () => { let r: any; try { r = (await fetch('/items').then(check)).items } catch { r = [] } return r }", CHECKS],
  'a request for each item': ["async () => { let r: any; try { r = await Promise.all([1, 2].map((id) => request(id))) } catch { r = [] } return r }", CHECKS],
  'a request for each item, by name': ["async () => { let r: any; try { r = await Promise.all([1, 2].map(request)) } catch { r = [] } return r }", CHECKS],
  'an answer whose items are checked': ["async () => { let r: any; try { r = (await request()).map((x: any) => parse(x)) } catch { r = [] } return r }", CHECKS],
  'an answer that is searched': ["async () => { let r: any; try { r = (await request()).find((x: any) => parse(x)) } catch { r = null } return r }", CHECKS],
  'an answer that is summed up': ["async () => { let r: any; try { r = (await request()).reduce((n: any, x: any) => n + parse(x), 0) } catch { r = 0 } return r }", CHECKS],
  'a member of a request that fails, given on': ['async () => { let items: any = []; try { items = (await request()).items } catch { items = [] } return { items } }', FAILS],
  'an export that leaves the page': ["async () => { try { const m = await import('./api'); return m.leave() } catch { return null } }"],
  'an export that leaves the page, with a value after it': ["async () => { let n = 0; try { const m = await import('./api'); m.leave(); n = 1 } catch { n = 2 } return n }"],
}

describe('a loader uses what handled code leaves in a variable', () => {
  for (const [label, [loader, top = '']] of Object.entries(LATER)) {
    const compiled = (run: string, target: (typeof TARGETS)[number]) => compileApp(withLoader(loader.replaceAll('RUN', run), top.replaceAll('RUN', run)), target, FILES)
    it.each(TARGETS)(`${label}: an export that leaves the page is refused (%s)`, (target) => {
      expect(() => compiled('leave', target)).toThrow('`loader` cannot be lowered to iOS/Android')
    })
    it.each(TARGETS)(`${label}: any other export compiles (%s)`, (target) => {
      expect(() => compiled('load', target)).not.toThrow()
    })
  }
})

describe('a loader calls a function of a list that handled code spreads', () => {
  it.each(TARGETS)('one that leaves the page is refused (%s)', (target) => {
    const loader = 'async () => { let all: any[]; try { all = [...(await pickAll())] } catch { all = [] } return all.map((run) => run()) }'
    expect(() => compileApp(withLoader(loader, "import { pickAll } from './pick'\n"), target, FILES)).toThrow('`loader` cannot be lowered to iOS/Android')
  })
})

describe('a loader handles what goes wrong', () => {
  for (const [label, [loader, top = '']] of Object.entries(HANDLED)) {
    it.each(TARGETS)(`${label}: compiles (%s)`, (target) => {
      expect(() => compileApp(withLoader(loader, top), target, FILES)).not.toThrow()
    })
  }
})
