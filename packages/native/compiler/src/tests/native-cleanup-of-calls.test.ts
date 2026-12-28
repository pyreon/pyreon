// What the call of a function gives when a callback of `onMount` returns it: the cleanup, nothing, or something the
// source does not say, which is named. The ways to write the callback itself are in native-returned-cleanup.test.ts.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

type Row = readonly [name: string, file: string, inside: string, callback: string]

/** What becomes of what the callback returns, on both targets. */
function given([, file, inside, callback]: Row): readonly string[] {
  return (['swift', 'kotlin'] as const).map((target) => {
    const { code, warnings } = transform(
      `import { Stack, Text } from '@pyreon/primitives'
import { batch, computed, signal, untrack } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
const total = signal(0)
const reset = () => { total.set(0) }
${file}
export function App() {
  const n = signal(0)
  ${inside}
  onMount(${callback})
  return <Stack><Text>{n()}</Text></Stack>
}`,
      { target },
    )
    const isNamed = warnings.some((w) => w.includes('the compiler cannot see whether that is a cleanup'))

    return isNamed ? 'named' : /onDisappear|onDispose/.test(code) ? 'cleanup' : 'nothing'
  })
}

const GO = '() => { return go() }'

const CLEANUPS: readonly Row[] = [
  ['a function that gives one behind a condition', 'function go() { return total() > 1 && reset }', '', GO],
  ['a function that gives one or nothing', 'function go() { return total() > 1 ? reset : undefined }', '', GO],
  ['a short function that gives one of two', 'const go = () => (total() > 1 ? reset : reset)', '', '() => go()'],
  ['a computed with statements', '', 'const held = computed(() => { if (n() > 1) return reset; return undefined })', '() => { return held() }'],
  ['a name in parentheses', '', '', '() => { return (reset) }'],
]

const NOTHING: readonly Row[] = [
  ['an `async` function of the file', 'async function go() { total.set(1); return reset }', '', GO],
  ['an `async` function of the component', '', 'const later = async () => { n.set(1) }', '() => { return later() }'],
  ['a promise by its type', 'async function go(): Promise<void> { total.set(1) }', '', GO],
  ['a function of the file that calls itself', 'function go(): any { if (total() > 9) return go(); total.set(1) }', '', GO],
  ['a function of the component that calls itself', '', 'const again = (): any => { if (n() > 9) return again(); n.set(1) }', '() => { return again() }'],
  ['`undefined`', '', '', '() => { n.set(1); return undefined }'],
  ['a function that gives `undefined`', 'function go() { total.set(1); return undefined }', '', GO],
  ['a function that gives a number', 'function go() { total.set(1); return 1 }', '', GO],
  ['a function that gives what a method of the platform does', "function go() { return console.log('x') }", '', GO],
  ['a function that gives a write', 'function go() { return total.set(1) }', '', GO],
  ['a function that gives a batch', 'function go() { return batch(() => { total.set(1) }) }', '', GO],
  ['a function that gives a promise', "function go() { return fetch('/x').then(reset) }", '', GO],
  ['a boolean', '', '', '() => { return !n() as any }'],
  ['a list', '', '', '() => { return [reset] as any }'],
  ['a method of the platform, further down', '', '', '() => { return window.history.back() as any }'],
]

const NAMED: readonly Row[] = [
  ['a function that gives what a global one does', 'function go() { return setInterval(reset, 10) }', '', GO],
  ['a function that calls one of two', 'function go() { return (total() > 1 ? reset : reset)() }', '', GO],
  ['a function that calls a member of an object', 'const tools = { on: () => reset }\nfunction go() { return tools.on() }', '', GO],
  ['a member of an object of the component', '', 'const tools = { on: () => reset }', '() => { return tools.on() }'],
  ['a member of what a call gives', 'function make() { return { on: () => reset } }', '', '() => { return make().on() }'],
  ['one of two functions', '', 'const stop = () => { n.set(0) }', '() => { return (n() > 1 ? reset : stop)() }'],
  ['a name that `untrack` runs', '', '', '() => { return untrack(reset) as any }'],
]

describe('a callback of `onMount` that returns a call', () => {
  it.each(CLEANUPS)('%s is the cleanup', (...row) => expect(given(row)).toEqual(['cleanup', 'cleanup']))
  it.each(NOTHING)('%s is nothing', (...row) => expect(given(row)).toEqual(['nothing', 'nothing']))
  it.each(NAMED)('%s runs, and is named', (...row) => expect(given(row)).toEqual(['named', 'named']))
})
