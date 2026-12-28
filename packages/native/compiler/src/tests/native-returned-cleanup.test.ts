// What the callback of `onMount` or `effect` returns: a function is the cleanup, in whatever way it is written, and
// anything else is nothing. A cleanup runs only when the callback returned it.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { gives, isSubscription } from '../returned-cleanup'
import type { TypeIR } from '../types'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const file = (...components: string[]): string => `import { Stack, Text } from '@pyreon/primitives'
import { batch, computed, effect, signal, untrack } from '@pyreon/reactivity'
import { onMount, type CleanupFn } from '@pyreon/core'
import { useNavigate } from '@pyreon/router'
import { useToggle } from '@pyreon/hooks'
import { createFlow } from '@pyreon/flow'
import { defineStore } from '@pyreon/store'
type Bus = { end: () => void; begin: () => () => void }
const total = signal(0)
const useCart = defineStore('cart', () => {
  const count = signal(0)
  const clear = () => { count.set(0) }
  const open = (by: number): (() => void) => { count.set(by); return begin() }
  const openOne = () => open(1)
  const follow = (bus: Bus): (() => void) => bus.begin()
  const leave = () => { clear() }
  return { count, clear, open, openOne, follow, leave }
})
${components.join('\n')}
function begin(): () => void { return () => { total.set(0) } }
function pass(): () => void { return begin() }
function endOf(bus: Bus) { return bus.end }
function beginOf(bus: Bus): () => void { return bus.begin() }
function passOn() { return pass() }
const reset = () => total.set(0)
function note() { total.set(2) }`

const component = (statement: string, name = 'App'): string => `export function ${name}(props: { onReady: () => void; listen: (fn: () => void) => () => void; end?: () => void; tell?: (fn: () => void) => () => void; stops: (() => void)[]; bus: Bus }) {
  const busy = signal(false)
  const n = signal(0)
  const navigate = useNavigate()
  const stop = () => { n.set(0) }
  const start = (): (() => void) => { n.set(1); return () => { n.set(0) } }
  const bump = () => { n.set(n() + 1) }
  const open = useToggle(false)
  const cart = useCart()
  const flow = createFlow<{ label: string }>({ nodes: [], edges: [] })
  ${statement}
  return <Stack><Text>{n()}</Text></Stack>
}`

const app = (statement: string): string => file(component(statement))

const both = (statement: string) => [transform(app(statement), { target: 'swift' }), transform(app(statement), { target: 'kotlin' })] as const

/** Callbacks that return a cleanup. */
const CLEANUPS: Readonly<Record<string, string>> = {
  'a closure after an early return': '() => { if (busy()) return; n.set(1); return () => { n.set(0) } }',
  'a function by its name': '() => { n.set(1); return stop }',
  'a function by its name, after an early return': '() => { if (busy()) return; return stop }',
  'one of two values': '() => { return busy() ? () => { n.set(0) } : undefined }',
  'a closure inside an if': '() => { if (busy()) { return () => { n.set(0) } } n.set(2) }',
  'a closure with a type': '() => { return (() => { n.set(0) }) as () => void }',
  'a constant of the callback': '() => { const id = setInterval(() => n.set(1), 100); const end = () => clearInterval(id); return end }',
  'the call of a function of the component': '() => { return start() }',
  'the call of a function of the file': '() => { return begin() }',
  'the call of a function that passes one on': '() => { return pass() }',
  'the call of a prop': '() => { return props.listen(() => n.set(1)) }',
  'a call without a block': '() => start()',
  'a name without a block': '() => stop',
  'a name with `!`': '() => { n.set(1); return stop! }',
  'a prop with `!`': '() => { n.set(1); return props.end! }',
  'a prop that can be missing': '() => { n.set(1); return props.end }',
  'a variable of the callback with `!`': '() => { let off: (() => void) | undefined; if (busy()) { off = () => { n.set(0) } } return off! }',
  'one of two values with `!`': '() => { return busy() ? props.end! : undefined }',
  'an element of a list': '() => { n.set(1); return props.stops[0] }',
  'the call of a prop with `!`': '() => { return props.tell!(() => n.set(1)) }',
  'the call of a function of the file that reads it from an object': '() => { return endOf(props.bus) }',
  'the call of a function of the file that says so': '() => { return beginOf(props.bus) }',
  'the call of a function of the file that calls one': '() => { return passOn() }',
  'the call of an action of a store': '() => { return cart.store.open(2) }',
  'the call of an action of a store that passes one on': '() => { return cart.store.openOne() }',
  'the call of an action of a store that says so': '() => { return cart.store.follow(props.bus) }',
  'a call inside untrack': '() => { n.set(1); return untrack(() => start()) }',
  'a name inside untrack': '() => { n.set(1); return untrack(() => stop) }',
  'a condition with another cleanup behind it': '() => { return (busy() && stop) || bump }',
  'one of two values, beside a write': '() => { return busy() ? total.set(1) : stop }',
  'one of three values, beside a write': '() => (busy() ? stop : n() > 1 ? total.set(1) : undefined)',
  'a subscription': '() => { return flow.onConnect(() => n.set(1)) }',
}

/** Callbacks that return nothing. */
const NOTHING: Readonly<Record<string, string>> = {
  'a write': '() => { if (busy()) return n.set(1); n.set(2) }',
  'a write of the file': '() => { if (busy()) return total.set(1); n.set(2) }',
  'a function of the component without a result': '() => { if (busy()) return bump(); n.set(2) }',
  'a function of the file without a result': '() => { if (busy()) return note(); n.set(2) }',
  'the function of a hook': "() => { if (busy()) return navigate('/'); n.set(2) }",
  'a prop without a result': '() => { if (busy()) return props.onReady(); n.set(2) }',
  'a prop that can be missing, without a result': '() => { if (busy()) return props.end?.(); n.set(2) }',
  'a function of the file that is a write': '() => { if (busy()) return reset(); n.set(2) }',
  'an action of a store without a result': '() => { if (busy()) return cart.store.clear(); n.set(2) }',
  'an action of a store that calls one without a result': '() => { if (busy()) return cart.store.leave(); n.set(2) }',
  'one of two writes': '() => { return busy() ? n.set(1) : total.set(1) }',
  'a method of a hook without a result': '() => { if (busy()) return open.setTrue(); n.set(2) }',
  'a method of the platform': "() => { if (busy()) return console.log('busy'); n.set(2) }",
  'a batch': '() => { if (busy()) return batch(() => { n.set(1); total.set(1) }); n.set(2) }',
}

/** Cleanups of a function or a computed whose own type native code cannot tell, so these are read here and not built. */
const UNTYPED: Readonly<Record<string, readonly [declared: string, callback: string]>> = {
  'the call of a function that passes one on': ['const relay = () => props.listen(() => n.set(1))', '() => { return relay() }'],
  'the call of a function that gives a closure': ['const begins = () => { n.set(1); return () => { n.set(0) } }', '() => begins()'],
  'a computed that holds a function': ['const held = computed(() => () => { n.set(0) })', '() => { n.set(1); return held() }'],
}

const WAYS_OUT = 'onMount(() => { if (busy()) return; if (n() > 1) { return () => { n.set(0) } } n.set(1) })'
const ASYNC = 'onMount(async () => { n.set(1); return () => { n.set(0) } })'

describe('what `onMount` and `effect` return', () => {
  for (const [name, callback] of Object.entries(CLEANUPS)) {
    it(`${name} is the cleanup`, () => {
      for (const run of ['onMount', 'effect']) {
        const [swift, kotlin] = both(`${run}(${callback})`)
        // An effect that reads a function of the props does not run again on iOS when it changes, and says so.
        expect([swift.warnings.filter((w) => !w.includes('whose value Swift cannot compare')), kotlin.warnings]).toEqual([[], []])
        expect(swift.code).toContain('.onDisappear { __pyEffect0Cleanup?()')
        expect(kotlin.code).toContain('onDispose { cleanup?.invoke() }')
      }
    })
  }

  for (const [name, [declared, callback]] of Object.entries(UNTYPED)) {
    it(`${name} is the cleanup`, () => {
      for (const run of ['onMount', 'effect']) {
        const [swift, kotlin] = both(`${declared}\n  ${run}(${callback})`)
        expect([...swift.warnings, ...kotlin.warnings].filter((w) => w.includes('is a cleanup'))).toEqual([])
        expect(swift.code).toContain('.onDisappear { __pyEffect0Cleanup?()')
        expect(kotlin.code).toContain('onDispose { cleanup?.invoke() }')
      }
    })
  }

  for (const [name, callback] of Object.entries(NOTHING)) {
    it(`${name} is nothing`, () => {
      for (const run of ['onMount', 'effect']) {
        const [swift, kotlin] = both(`${run}(${callback})`)
        expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
        expect(`${swift.code}${kotlin.code}`).not.toMatch(/[Cc]leanup/)
      }
    })
  }

  it('all of them build, as the components of one file', () => {
    const all = [...Object.values(CLEANUPS), ...Object.values(NOTHING)].flatMap((callback) => [`onMount(${callback})`, `effect(${callback})`])
    const source = file(...[...all, WAYS_OUT, ASYNC].map((statement, i) => component(statement, `Part${i}`)))
    const [swift, kotlin] = [transform(source, { target: 'swift' }), transform(source, { target: 'kotlin' })]
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)

  it('a call without a block and without a result stands alone', () => {
    const [swift, kotlin] = both('onMount(() => bump())')
    expect(swift.code).toMatch(/\.onAppear \{\n\s*bump\(\)\n\s*\}/)
    expect(kotlin.code).toMatch(/LaunchedEffect\(Unit\) \{\n\s*bump\(\)\n\s*\}/)
  })

  it('each way out of the callback without a cleanup says so', () => {
    const [swift, kotlin] = both(WAYS_OUT)
    expect(swift.code.match(/^\s*return nil$/gm)).toHaveLength(2)
    expect(kotlin.code.match(/^\s*return null$/gm)).toHaveLength(2)
  })

  it('an async callback has no cleanup', () => {
    for (const { code } of both(ASYNC)) {
      expect(code).not.toMatch(/[Cc]leanup|onDisappear|onDispose/)
      // Only `stop` and `start` of the component write it.
      expect(code.match(/n = 0/g)).toHaveLength(2)
    }
  })

  it('one closure at the end that reads no constant of the callback stands beside it', () => {
    const [swift, kotlin] = both('onMount(() => { n.set(1); return () => { n.set(0) } })')
    expect(swift.code).toContain('.onDisappear {\n        n = 0\n')
    expect(kotlin.code).toContain('onDispose {\n      n = 0L\n')
    expect(`${swift.code}${kotlin.code}`).not.toContain('__pyEffect0')
  })

  it('a call nobody can judge runs, and is named', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = transform(app('onMount(() => { return tools.start() })').replace('function note()', 'const tools = { start: () => { total.set(3) } }\nfunction note()'), { target })
      expect(warnings.join('\n')).toMatch(/^Component App: a callback of onMount or effect returns `tools\.start\(…\)`, .* write it without `return`\.$/m)
      expect(code).toMatch(/^\s*tools\.start\(\)$/m)
    }
  })

  it('a result the file only names can be a cleanup, and is named', () => {
    const source = app('onMount(() => { return props.tell(() => n.set(1)) })').replace('tell?: (fn: () => void) => () => void', 'tell: (fn: () => void) => CleanupFn')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(source, { target }).warnings).toContainEqual(expect.stringContaining('returns `props.tell(…)`, and the compiler cannot see whether that is a cleanup'))
    }
  })

  it('a write beside a cleanup is a statement', () => {
    for (const callback of ['() => { return busy() ? n.set(1) : stop }', '() => (busy() ? n.set(1) : stop)']) {
      const [swift, kotlin] = both(`onMount(${callback})`)
      expect(swift.code).toMatch(/if busy \{\n\s*n = 1\n\s*return nil\n\s*\}\n\s*return stop\n/)
      expect(kotlin.code).toMatch(/if \(busy\) \{\n\s*n = 1L\n\s*return null\n\s*\}\n\s*return ::stop\n/)
    }
  })

  it('`!` is left out, because what it is written on can be missing', () => {
    for (const { code } of both('onMount(() => { n.set(1); return busy() ? props.end! : stop! })')) expect(code).toMatch(/return .*busy.* end .*(?:self\.)?stop$/m)
  })

  it('a condition in front of the cleanup gives the cleanup or nothing', () => {
    const [swift, kotlin] = both('onMount(() => { n.set(1); return busy() && stop })')
    expect(swift.code).toContain('return busy ? stop : nil')
    expect(kotlin.code).toContain('return if (busy) ::stop else null')
    const [swiftOr, kotlinOr] = both('onMount(() => { n.set(1); return (busy() && stop) || bump })')
    expect(swiftOr.code).toContain('(busy ? stop : nil) ?? bump')
    expect(kotlinOr.code).toContain('(if (busy) ::stop else null) ?: ::bump')
  })

  it('the type decides about an expression that belongs to a package', () => {
    const answer = (type: TypeIR) => gives({ kind: 'ext-expr', plugin: '@pyreon/rx', type: 'first', payload: {}, args: [] }, { decls: [], infer: () => type, fileFunction: () => undefined, action: () => undefined })
    expect(answer({ kind: 'function', params: [], returnType: { kind: 'unknown' } })).toBe('cleanup')
    expect(answer({ kind: 'number' })).toBe('nothing')
    expect(answer({ kind: 'unknown' })).toBe('unknown')
    expect(answer({ kind: 'unknown', isVoid: true })).toBe('nothing')
    expect(answer({ kind: 'typeRef', name: 'CleanupFn', args: [] })).toBe('unknown')
    expect(answer({ kind: 'union', branches: [{ kind: 'typeRef', name: 'CleanupFn', args: [] }, { kind: 'undefined' }] })).toBe('unknown')
  })

  it('every method of a package that gives a function is known as a subscription', () => {
    const root = join(import.meta.dirname, '../../../..')
    // The server packages have no native form.
    const sources = ['core', 'fundamentals'].flatMap((group) => readdirSync(join(root, group)).filter((name) => !name.endsWith('server')).map((name) => join(root, group, name, 'src'))).filter((dir) => existsSync(dir))
    const files = sources.flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((path) => /\.tsx?$/.test(path) && !/test|native-plugin|manifest/.test(path))
        .map((path) => readFileSync(join(dir, path), 'utf8')),
    )
    const named = files.flatMap((source) => [...source.matchAll(/^export type (\w+) = \(\) => void;?$/gm)].map((found) => found[1]!))
    expect(named).toContain('CleanupFn')
    // `onConnect: (callback: …) => () => void` and `subscribe(listener: …): CleanupFn`, as members of a type.
    const member = new RegExp(`^ {2,}(?:readonly )?(\\w+)\\??(?:\\(.*\\):|: \\(.*\\) =>) (?:\\(\\) => void|${named.join('|')});?$`, 'gm')
    const names = new Set(files.flatMap((source) => [...source.matchAll(member)].map((found) => found[1]!)))
    expect([...names]).toEqual(expect.arrayContaining(['onConnect', 'onTransition', 'subscribe', 'observe']))
    // `watch` is a member of the store that the URL cells share, which `@pyreon/url-state` does not export.
    expect([...names].filter((name) => name !== 'watch' && !isSubscription(name))).toEqual([])
  })
})

describe('a parameter that is changed', () => {
  const changed = (statement: string) => both(statement).map(({ warnings }) => warnings.filter((w) => w.startsWith('The parameter')))
  const NAMED = ['The parameter `x` is changed. A native parameter cannot be changed, so the build fails on both targets. Change a variable: `let next = x`.']

  for (const [name, statement] of Object.entries({
    'of an update': 'const add = () => { n.update((x) => { x = x + 1; return x }) }',
    'of a function': 'const add = (x: number) => { x += 1; n.set(x) }',
    'by one': 'const add = (x: number) => { x++; n.set(x) }',
  })) {
    it(`${name} is named`, () => expect(changed(statement)).toEqual([NAMED, NAMED]))
  }

  it('a variable of the same name is not one', () => {
    expect(changed('const add = (x: number) => { if (x > 1) { let x = 2; x = x + 1; n.set(x) } }')).toEqual([[], []])
  })
})
