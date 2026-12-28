// JSON has no functions. The web drops such a field when it writes; natively Swift does not build and Kotlin throws when the
// line runs, and neither names the type. So every type a file stores, fetches or parses that holds a function is named.

import { describe, expect, it } from 'vitest'
import { typeContainsFunction } from '../infer-type'
import type { StructIR, TypeIR } from '../types'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const TYPES = `type Hook = { id: string; run: () => void }
type Page = { title: string; hooks: Hook[] }
type Plain = { title: string }
`

const app = (body: string, view = 'null'): string => `import { useStorage } from '@pyreon/storage'
import { useFetch } from '@pyreon/hooks'
import { Button, Text } from '@pyreon/primitives'
${TYPES}
export function App() {
  ${body}
  return ${view}
}`

describe.each(TARGETS)('a type that holds a function, carried as JSON, %s', (target) => {
  const warned = (src: string): string[] => transform(src, { target }).warnings.filter((w) => w.includes('JSON has no functions'))

  it.each([
    ['stored', app(`const page = useStorage<Page>('page', { title: '', hooks: [] })`, '<Text>{page().title}</Text>'), 'The stored signal `page` carries `Page`, which holds a function (`hooks[].run`), as JSON.'],
    ['fetched', app(`const page = useFetch<Page>('/page')`, '<Text>{page.data()?.title}</Text>'), 'carries `Page`, which holds a function (`hooks[].run`), as JSON.'],
    ['parsed', app(`const read = () => { const page = JSON.parse('{}') as Page; console.log(page.title) }`, '<Button onPress={read}>x</Button>'), 'carries `Page`, which holds a function (`hooks[].run`), as JSON.'],
  ])('%s: the type and the field are named', (_, src, message) => {
    expect(warned(src)).toEqual([expect.stringContaining(message)])
  })

  it('a type without one is not', () => {
    expect(warned(app(`const page = useStorage<Plain>('page', { title: '' })`, '<Text>{page().title}</Text>'))).toEqual([])
  })
})

it('types that refer to each other are read once each', () => {
  const ref = (n: number): TypeIR => ({ kind: 'typeRef', name: `T${n % 60}`, args: [] })
  const structs = Array.from({ length: 60 }, (_, i): StructIR => ({ name: `T${i}`, fields: [1, 2, 3].map((k) => ({ name: `f${k}`, type: ref(i + k) })) }) as StructIR)
  const started = performance.now()

  expect(typeContainsFunction(ref(0), structs)).toBe(false)
  expect(performance.now() - started).toBeLessThan(2000)
})
