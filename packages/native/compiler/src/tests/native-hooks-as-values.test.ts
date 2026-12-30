import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

/**
 * A hook gives native code something only where a component declares it (`const payments = usePayments()`). Called
 * inside other code, it stops the build with the declaration to write, and never leaves its bare name in the output (#5338).
 */

const app = (body: string, view: string): string => `import { signal } from '@pyreon/reactivity'
import { usePayments, useShare as useSend, useToggle } from '@pyreon/hooks'
import { useQuery } from '@pyreon/query'
import { useHotkey } from '@pyreon/hotkeys'
import { useParams } from '@pyreon/router'
import { useStorage } from '@pyreon/storage'
import { Button, Stack, Text, Web } from '@pyreon/primitives'
const show = (x: unknown): string => 'a'
export function App() { ${body}; return ${view} }`

const button = (call: string): string => `<Button onPress={() => { ${call} }}>Buy</Button>`

const INSIDE: Record<string, [body: string, view: string]> = {
  'a list': [`const xs = [usePayments()]`, button(`xs[0].purchase('pro')`)],
  'an object': [`const o = { pay: usePayments() }`, button(`o.pay.purchase('pro')`)],
  'an argument': [`const text = show(usePayments())`, `<Text>{text}</Text>`],
  'a branch': [`const on = signal(true); const pay = on() ? usePayments() : null`, button(`pay?.purchase('pro')`)],
  'a call of a method': [`const on = signal(true)`, button(`usePayments().purchase('pro')`)],
  'a handler': [`const buy = () => { const pay = usePayments(); pay.purchase('pro') }`, button('buy()')],
}

describe.each(['swift', 'kotlin'] as const)('%s: a hook inside other code', (target) => {
  it.each(Object.entries(INSIDE))('%s stops the build with what to write', (_, [body, view]) => {
    expect(() => transform(app(body, view), { target })).toThrow('[Pyreon] `usePayments()` is called inside other code, and native code has what a hook gives only under a name of its own. Declare it in the component, `const payments = usePayments()`, and use `payments` there.')
  })

  it.each([
    ['useStorage', `const xs = [useStorage('name', 'a')]`, '<Text>{xs.length}</Text>'],
    ['useQuery', 'const n = 1', `<Text>{show(useQuery<string[]>(() => ({ queryKey: ['a'], queryFn: () => fetch('/a').then((r) => r.json()) })))}</Text>`],
    ['useToggle', 'const n = 1', button('useToggle(true).toggle()')],
    ['useParams', `const text = show(useParams())`, '<Text>{text}</Text>'],
  ])('a hook of any package stops it: %s', (hook, body, view) => {
    const name = hook.charAt(3).toLowerCase() + hook.slice(4)

    const call = hook === 'useParams' ? 'useParams()' : `${hook}(…)`

    expect(() => transform(app(body, view), { target })).toThrow(`\`${call}\` is called inside other code, and native code has what a hook gives only under a name of its own. Declare it in the component, \`const ${name} = ${call}\``)
  })

  it.each([
    ['in a list', `const xs = [useHotkey('mod+s', () => {})]`, '<Text>{xs.length}</Text>'],
    ['declared', `const off = useHotkey('mod+s', () => {})`, '<Text>{show(off)}</Text>'],
    ['in a handler', 'const n = 1', button(`useHotkey('mod+s', () => {})`)],
  ])('a hook that gives nothing stops it %s, and the message has the statement to write', (_, body, view) => {
    expect(() => transform(app(body, view), { target })).toThrow('`useHotkey(…)` is called inside other code, and it gives nothing in native code. Call it in the component, as a statement of its own: `useHotkey(…)`.')
    expect(() => transform(app(`useHotkey('mod+s', () => {})`, '<Text>a</Text>'), { target })).not.toThrow()
  })

  it('the message has the name of the import', () => {
    expect(() => transform(app(`const xs = [useSend()]`, `<Text>{xs.length}</Text>`), { target })).toThrow('`useSend()` is called inside other code')
  })

  it('builds where only the web build reads it', () => {
    const { code } = transform(app('const n = 1', `<Stack><Text>{n}</Text><Web><Text>{[usePayments()].length}</Text></Web></Stack>`), { target })

    expect(code).not.toContain('usePayments')
  })

  it('builds from a declaration of the component, beside a parameter with its name', () => {
    const body = `const pay = usePayments(); const found = signal(''); const names = ['a', 'b']`
    const { code, warnings } = transform(app(body, button(`pay.purchase('pro'); names.forEach((pay) => { found.set(pay.toUpperCase()) })`)), { target })

    expect(warnings).toEqual([])
    expect(code).toMatch(/pay\.purchase\("pro"\)/)
    expect(code).toMatch(target === 'swift' ? /found = pay\.uppercased\(\)/ : /found = pay\.uppercase\(\)/)
  })
})
