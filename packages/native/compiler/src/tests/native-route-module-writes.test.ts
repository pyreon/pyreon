// A statement of a module runs once when the web app loads, and native leaves it out. A guard that reads what it writes
// would answer with the value before it; and a page renders after a `throw` that is left out of its body.

import { describe, expect, it } from 'vitest'
import { compileApp, TARGETS, withGuard, withPage, type Files } from './route-app'

const STATE: Files = { '/app/state.tsx': "import { signal } from '@pyreon/reactivity'\nexport const locked = signal(false)\nexport function lock() { locked.set(true) }\nexport const isOpen = (): boolean => !locked()" }

describe('a guard whose value a statement of a module writes is refused', () => {
  const ROWS: Record<string, readonly [guard: string, top: string, more?: Files]> = {
    'the guard itself': ['check', 'let check = () => true\ncheck = () => authed()'],
    'a function it calls': ['() => can()', 'let check = () => true\ncheck = () => authed()\nfunction can(): boolean { return check() }'],
    'in an `if`': ['() => check()', 'let check = () => true\nif (Math.random() > 0) { check = () => authed() }'],
    'in a function that the statement calls': ['() => check()', 'let check = () => true\nfunction init() { check = () => authed() }\ninit()'],
    'a signal': ['() => !locked()', 'const locked = signal(false)\nlocked.set(true)'],
    'a member': ['() => flags.open', 'const flags = { open: true }\nflags.open = false'],
    'by `Object.assign`': ['() => flags.open', 'const flags = { open: true }\nObject.assign(flags, { open: false })'],
    'a signal of another file': ['() => isOpen()', "import { isOpen, lock } from './state'\nlock()", STATE],
    'in what a `const` is set to': ['() => check()', 'let check = () => true\nconst ready = (check = () => authed(), 1)'],
    'in a function that a `const` calls': ['() => !locked()', 'const locked = signal(false)\nfunction init() { locked.set(true); return 1 }\nexport const ready = init()'],
    'through another name': ['() => flags.open', 'const flags = { open: true }\nconst same = flags\nsame.open = false'],
    'through another name that a pattern sets': ['() => flags.open', 'const flags = { open: true }\nlet same: any = null;\n({ f: same } = { f: flags })\nsame.open = false'],
    'through another name of a pattern': ['() => flags.open', 'const flags = { open: true }\nconst { f: same } = { f: flags }\nsame.open = false'],
    'through a parameter': ['() => flags.open', 'const flags = { open: true }\nfunction close(f: { open: boolean }) { f.open = false }\nclose(flags)'],
    'by `delete`': ['() => flags.open === true', 'const flags: { open?: boolean } = { open: true }\ndelete flags.open'],
    'by a pattern': ['() => flags.open', 'const flags = { open: true };\n[flags.open] = [false]'],
    'in a loop over a list': ['() => !locked()', 'const locked = signal(false)\nfor (const one of [locked]) one.set(true)'],
    'by a package that gets it': ['() => flags.open', "import { patch } from 'patcher'\nconst flags = { open: true }\npatch(flags)"],
    'by a function that a timer gets': ['() => !locked()', 'const locked = signal(false)\nsetTimeout(locked.set, 10, true)'],
    'in a `static` block': ['() => !locked()', 'const locked = signal(false)\nclass Lock { static { locked.set(true) } }'],
    'in a file that is only imported': ['() => isOpen()', "import { isOpen } from './state'\nimport './setup'", { ...STATE, '/app/setup.ts': "import { lock } from './state'\nlock()" }],
  }
  for (const [label, [guard, top, more]] of Object.entries(ROWS)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compileApp(withGuard(guard, top), target, more)).toThrow(/cannot be lowered to iOS\/Android: `(?:check|locked|flags)`, which it reads, gets another value from a statement of the module \(.*\), and that does not run on iOS\/Android/)
    })
  }

  it.each(TARGETS)('and one that no statement writes to compiles (%s)', (target) => {
    const calm: Record<string, readonly [string, string]> = {
      'written when the user acts': ['check', 'let check = () => authed()\nexport function leave() { authed.set(false) }'],
      'a statement about something else': ['() => authed()', 'const seen = signal(0)\nseen.set(1)'],
      'a value that only reads it': ['() => authed()', "const label = authed() ? 'in' : 'out'\nconsole.log(label)"],
      'a function that a package calls later': ['() => authed()', "import { createHttp } from '@pyreon/http'\nexport const http = createHttp({ baseUrl: 'https://example.dev', onError: () => { authed.set(false) } })"],
      'a component that a statement mounts': ['() => authed()', "import { onMount } from '@pyreon/core'\nfunction Start() { onMount(() => { authed.set(true) }); return <Text>s</Text> }\nexport const all = [Start]"],
      'a statement that only listens': ['() => authed()', "authed.subscribe(() => console.log('changed'))"],
    }
    for (const [label, [guard, top]] of Object.entries(calm)) expect(() => compileApp(withGuard(guard, top), target), label).not.toThrow()
  })
})

describe('a page does not render after a `throw`', () => {
  const IN_BODY = /`throw` in a component's body \(.*\) cannot be lowered to iOS\/Android: the page would render/

  it.each(TARGETS)('in its body, and in what the body calls (%s)', (target) => {
    expect(() => compileApp(withPage("if (!authed()) throw new Error('no access')"), target)).toThrow(IN_BODY)
    expect(() => compileApp(withPage('assertAdmin()', "function assertAdmin() { if (!authed()) throw new Error('no') }"), target)).toThrow(IN_BODY)
    expect(() => compileApp(withPage('assertAdmin()', "import { assertAdmin } from './assert'"), target, { '/app/assert.ts': "import { user } from './api'\nexport function assertAdmin() { if (user() === '') throw new Error('no') }" })).toThrow(IN_BODY)
  })

  it.each(TARGETS)('and it does where the error is caught, or comes later (%s)', (target) => {
    const top = "import { onMount } from '@pyreon/core'\nimport { effect } from '@pyreon/reactivity'\nimport { Button } from '@pyreon/primitives'"
    const calm = ["try { if (!authed()) throw new Error('x') } catch (e) { console.log(e) }", "onMount(() => { if (!authed()) throw new Error('x') })", "effect(() => { if (!authed()) throw new Error('x') })"]
    for (const statement of calm) expect(() => compileApp(withPage(statement, top), target), statement).not.toThrow()
    expect(() => compileApp(withPage("const save = () => { if (!authed()) throw new Error('x') }", top, '<Button onPress={save}>x</Button>'), target)).not.toThrow()
  })
})
