// A zero-argument call of a binding that holds a FUNCTION was emitted without its call: `cb()` became `cb`, the same
// bare read a signal's `count()` lowers to. Only a closure LITERAL (`const f = () => …`) was known to be callable, so
// `const cb = f`, `const cb = c() ? f : g`, `let g: (() => string) | undefined` and a component value `const h = go`
// were read as values: Swift did not compile ("function produces expected type 'String'; did you mean to call it"),
// and Kotlin compiled `String + Function0`, showing the lambda's debug text on Android. Whether a binding holds a
// function is now decided by its declared type or by what its initialiser evaluates to (`exprIsFunctionValued`), not
// by listing initialiser spellings.
//
// Kotlin also needs the callable REFERENCE for a function declared with `fun` (a top-level helper, a component
// handler): `val h = go` is "function invocation 'go()' expected"; it is `val h = ::go`. A lambda `val` (a handler's
// own `const f = () => …`) is a value already.
//
// Every shape is compiled on both targets; a validator whose toolchain is missing skips, except under
// PYREON_REQUIRE_NATIVE_VALIDATE=1 (the CI job), where it fails.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEAD = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
function stamp(): string { return 'x' }
function other(): string { return 'y' }
`

const app = (body: string, press = 'run'): string => `${HEAD}export function App() {
  const out = signal('')
  const n = signal(1)
  const c = signal(true)
${body}
  return <Stack><Text>{out()}</Text><Button onPress={${press}}>go</Button></Stack>
}`

interface Shape {
  readonly src: string
  /** Emitted on BOTH targets (the call the web makes). */
  readonly both: readonly string[]
  readonly kotlin?: readonly string[]
  readonly swift?: readonly string[]
}

const SHAPES: Record<string, Shape> = {
  'an alias and a later-assigned function-typed local': {
    src: app(`const run = () => {
    const f = () => 'x' + String(n())
    const cb = f
    let g: () => string
    g = f
    out.set(f() + cb() + g() + String(n()))
  }`),
    both: ['out = f() + cb() + g() + '],
  },
  'a ternary between two closures': {
    src: app(`const run = () => { const f = () => 'a'; const g = () => 'b'; const cb = c() ? f : g; out.set(cb()) }`),
    both: ['out = cb()'],
  },
  'an OPTIONAL function-typed local, assigned on one path and tested before the call': {
    src: app(`const run = () => { const f = () => 'a'; let g: (() => string) | undefined; if (c()) g = f; out.set(g ? g() : '-') }`),
    both: [],
    // Kotlin has no implicit null for an uninitialised local (the web's `undefined`).
    kotlin: ['var g: (() -> String)? = null', 'out = if (g != null) g() else "-"'],
    swift: ['var g: (() -> String)?', 'out = (g.map { g in g() } ?? "-")'],
  },
  'a top-level function bound to a local': {
    src: app(`const run = () => { const cb = stamp; out.set(cb()) }`),
    both: ['out = cb()'],
    kotlin: ['val cb = ::stamp'],
    swift: ['let cb = stamp'],
  },
  'a ternary between two top-level functions, and `??` onto one': {
    src: app(`const run = () => {
    const cb = c() ? stamp : other
    let m: (() => string) | undefined
    const fb = m ?? stamp
    out.set(cb() + fb())
  }`),
    both: ['out = cb() + fb()'],
    kotlin: ['val cb = if (c) ::stamp else ::other', 'val fb = (m ?: ::stamp)'],
  },
  'a component handler bound to a handler local and called': {
    src: app(`const go = () => out.set('x')
  const run = () => { const h = go; h() }`),
    both: [],
    kotlin: ['val h = ::go\n    h()'],
    swift: ['let h = go\n    h()'],
  },
  'a component value bound to a handler and passed as the press handler': {
    src: app(`const go = () => out.set('x')
  const h = go`, 'h'),
    both: [],
    kotlin: ['val h = ::go', 'Button(onClick = { h() })'],
    swift: ['let h = go', 'Button("go") { h() }'],
  },
  'an optional function-typed local that shadows a top-level function': {
    src: app(`const run = () => { let stamp: (() => string) | undefined; if (c()) stamp = other; out.set(stamp ? stamp() : '-') }`),
    both: [],
    kotlin: ['stamp = ::other', 'out = if (stamp != null) stamp() else "-"'],
    swift: ['stamp = other', 'out = (stamp.map { stamp in stamp() } ?? "-")'],
  },
  'a handler local that shadows a component handler is its own lambda': {
    src: app(`const go = () => out.set('g')
  const run = () => { const go = () => 'local'; const h = go; out.set(h()) }`),
    both: ['out = h()'],
    kotlin: ['val h = go'],
  },
}

describe('a binding that holds a function is called, not read', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    for (const target of ['swift', 'kotlin'] as const) {
      it(`${name} (${target})`, () => {
        const { code, warnings } = transform(shape.src, { target })
        expect(warnings).toEqual([])
        for (const text of [...shape.both, ...(shape[target] ?? [])]) expect(code).toContain(text)
        // A signal is still a bare read.
        expect(code).not.toMatch(/\bn\(\)/)
        const r = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
        expect(r.ok, r.error).toBe(true)
      })
    }
  }
})

describe('a binding whose type is not known', () => {
  // `any` cannot be read natively, so the build stops there. Written as a read, the handler would build and do nothing.
  const src = `import { Button } from '@pyreon/primitives'
export function App(props: { bag: any }) {
  const go = props.bag.go
  return <Button onPress={go}>x</Button>
}`

  it.each(['swift', 'kotlin'] as const)('is called by a handler (%s)', (target) => {
    expect(transform(src, { target }).code).toContain('{ go() }')
  })
})
