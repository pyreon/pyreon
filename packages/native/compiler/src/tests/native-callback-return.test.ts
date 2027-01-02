// An early `return` in a callback ends that callback and nothing else. Natively the statements of some callbacks stand
// inside a loop or a Kotlin lambda, which `return` alone would leave or could not.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEAD = `import { Button, Stack, Text } from '@pyreon/primitives'
import { effect, signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { useDebouncedCallback, useInterval, useKeyboard, useTimeout, useUpdateEffect } from '@pyreon/hooks'
import { useHotkey } from '@pyreon/hotkeys'
import { useForm } from '@pyreon/form'
import { useDroppable, useSortable } from '@pyreon/dnd'
type Row = { id: string }
`

const STREAM = `import { createHttp } from '@pyreon/http'
import { openNdjsonStream } from '@pyreon/http/stream'
import { useStream } from '@pyreon/query'
const api = createHttp({ baseUrl: 'https://api.example.com' })
const rows = api.endpoint('GET /export', { responseType: 'stream' })
`

/** Each callback returns early, in a loop too, gives values back that nobody reads, and ends with a value. */
const BODY = 'if (busy()) return; if (n() > 9) return next(); for (const x of [1, 2]) { if (x > 1) return n.set(x) } n.set(3); next()'
/** An effect and a function give their value to somebody, so these leave with a write only. */
const WRITES = BODY.replace('return next()', 'return n.set(0)')

const CALLBACKS: Readonly<Record<string, string>> = {
  onMount: `onMount(() => { ${BODY} })`,
  'the cleanup of onMount': `onMount(() => { n.set(1); return () => { ${BODY} } })`,
  'an async onMount': `onMount(async () => { ${BODY} })`,
  effect: `effect(() => { ${WRITES} })`,
  useInterval: `useInterval(() => { ${BODY} }, 1000)`,
  useTimeout: `useTimeout(() => { ${BODY} }, 1000)`,
  // A value it returns is its cleanup, so this one leaves without a value.
  useUpdateEffect: `useUpdateEffect(() => busy(), () => { ${BODY.replaceAll(/return [^;}]+/g, 'return ')} })`,
  setTimeout: `onMount(() => { setTimeout(() => { ${BODY} }, 100) })`,
  setInterval: `const tick = () => { setInterval(() => { ${BODY} }, 100) }`,
  useDebouncedCallback: `const later = useDebouncedCallback((x: number) => { ${BODY} }, 100)`,
  useHotkey: `useHotkey('mod+k', () => { ${BODY} })`,
  useKeyboard: `useKeyboard('Escape', () => { ${BODY} })`,
  onSubmit: `const form = useForm({ initialValues: { a: '' }, onSubmit: (values) => { ${BODY} } })`,
  onReorder: `const list = signal<Row[]>([]); const s = useSortable({ items: () => list(), by: (r) => r.id, onReorder: (order) => { ${BODY} } })`,
  onDrop: `const z = useDroppable({ onDrop: (src: Row) => { ${BODY} }, onDragEnter: () => { ${BODY} }, onDragLeave: () => { ${BODY} } })`,
  onEvent: `const s = useStream<Row>((ctx) => openNdjsonStream((c) => rows({ signal: c.signal, headers: c.headers }), { signal: ctx.signal, onStatus: ctx.onStatus }), { enabled: () => busy(), onEvent: (row) => { ${BODY} } })`,
  'a function': `const press = () => { ${WRITES} }`,
  'an async function': `const press = async () => { ${WRITES} }`,
  forEach: `const all = () => { [1, 2].forEach((x) => { if (busy()) return; if (x > 1) return next(); n.set(x) }) }`,
  'forEach with the index': `const all = () => { [1, 2].forEach((x, i) => { if (busy()) return n.set(i); if (x > 1) return next(); n.set(x) }) }`,
}

const component = (callback: string, name = 'App'): string => `export function ${name}() {
  const busy = signal(false)
  const n = signal(0)
  const next = () => n() + 1
  ${callback}
  return <Stack><Text>{n()}</Text><Button onPress={() => { ${BODY} }}>x</Button><Button onPress={async () => { ${BODY} }}>y</Button></Stack>
}`

const app = (callback: string): string => `${callback.includes('useStream') ? STREAM : ''}${HEAD}${component(callback)}`

/** The lines of `code` that leave by a `return` without a label, outside a function that is declared. */
function bareReturns(code: string): string[] {
  const lines = code.split('\n')
  const bare: string[] = []
  let declared = -1
  for (const line of lines) {
    const depth = line.search(/\S/)
    if (declared >= 0 && depth <= declared && line.trim() === '}') declared = -1
    else if (declared < 0 && depth > 0 && /^\s*fun .*\{$/.test(line)) declared = depth
    else if (declared < 0 && /^\s*return\b(?!@)/.test(line)) bare.push(line.trim())
  }

  return bare
}

describe('an early `return` ends the callback it is written in', () => {
  for (const [name, callback] of Object.entries(CALLBACKS)) {
    it(name, () => {
      const [swift, kotlin] = [transform(app(callback), { target: 'swift' }), transform(app(callback), { target: 'kotlin' })]
      expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
      expect(bareReturns(kotlin.code)).toEqual([])
      expect(swift.code).not.toMatch(/return next\(\)$/m)
      expect(kotlin.code).not.toMatch(/return(@\w+)? (n = |next\(\)$)/m)
    })
  }

  it('all of them build, as the components of one file', () => {
    const source = `${STREAM}${HEAD}${Object.values(CALLBACKS).map((callback, i) => component(callback, `Part${i}`)).join('\n')}`
    const [swift, kotlin] = [transform(source, { target: 'swift' }), transform(source, { target: 'kotlin' })]
    expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)

  it('a component reads the result of its own callback, unless the prop says there is none', () => {
    const child = (result: string): string => `${HEAD}function Child(props: { onBefore: () => ${result} }) { return <Button onPress={() => { props.onBefore() }}>c</Button> }
export function App() {
  const busy = signal(false)
  const n = signal(0)
  const next = () => n() + 1
  return <Stack><Text>{n()}</Text><Child onBefore={() => { if (busy()) return RESULT; return LAST }} /></Stack>
}`
    const read = child('boolean').replace('RESULT', 'false').replace('LAST', 'true')
    const unread = child('void').replace('RESULT', 'next()').replace('LAST', 'n.set(1)')
    for (const [source, swiftHas, kotlinHas] of [[read, 'return false', 'return@pyreonHandler false'], [unread, 'next()\n          return\n', 'next()\n        return@pyreonHandler\n']] as const) {
      const [swift, kotlin] = [transform(source, { target: 'swift' }), transform(source, { target: 'kotlin' })]
      expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
      expect(swift.code).toContain(swiftHas)
      expect(kotlin.code).toContain(kotlinHas)
      expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
    }
  }, 120_000)

  it('an effect that returns a write has no cleanup', () => {
    for (const target of ['swift', 'kotlin'] as const) expect(transform(app(CALLBACKS.effect!), { target }).code).not.toContain('Cleanup')
  })

  it('a value that does nothing goes', () => {
    const source = app("onMount(() => { if (busy()) return undefined; if (n() > 1) return null; if (n() > 0) return false; n.set(1) })")
    const [swift, kotlin] = [transform(source, { target: 'swift' }).code, transform(source, { target: 'kotlin' }).code]
    expect(`${swift}${kotlin}`).not.toMatch(/^\s*(nil|null|false|undefined)$/m)
    expect([validateSwiftWithStubs(swift).error ?? '', validateKotlin(kotlin).error ?? '']).toEqual(['', ''])
  }, 120_000)

  it('the interval goes on with the next tick on iOS', () => {
    const { code } = transform(app(CALLBACKS.useInterval!), { target: 'swift' })
    const loop = code.slice(code.indexOf('while !_Concurrency.Task.isCancelled {'), code.indexOf('pyreonCallback()'))
    expect(loop).toContain('let pyreonCallback = { () -> Void in')
    expect(loop).toContain('return')
  })

  it('a tick that waits is started, and the next one does not wait for it, as on the web', () => {
    const body = `await refresh(); if (busy()) return; n.set(1)`
    const { code, warnings } = transform(app(`const refresh = async () => { n.set(2) }; useInterval(async () => { ${body} }, 1000)`), { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).not.toContain('await pyreonCallback()')
    expect(code).toContain('let __first1 = refresh()')
    expect(code).toContain('(try await __first1.wait())')
    expect(validateSwiftWithStubs(code).error ?? '').toBe('')
  }, 120_000)

  it('a callback without an early return is written as before', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(app('useInterval(() => { n.set(1) }, 1000)'), { target }).code).not.toContain('pyreonCallback')
    }
  })
})
