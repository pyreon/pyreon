/**
 * `pending` is the name every Pyreon source has for TanStack's `isPending`. The
 * native containers carry one field for both, so both names lower to the same
 * code, in the call form and in the property form.
 */
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const app = (name: string, call: string) => `import { Stack, Text } from '@pyreon/primitives'
import { createHttp } from '@pyreon/http'
import { useInfiniteQuery, useMutation, useQuery } from '@pyreon/query'
type Todo = { id: number; title: string }
type Page = { items: Todo[]; next: number }
const api = createHttp({ prefix: 'https://example.test' })
const addTodo = api.endpoint('POST /t')
export function App() {
  const q = useQuery<Todo[]>(() => ({ queryKey: ['todos'], queryFn: () => fetch('https://example.test/t.json').then((r) => r.json()) }))
  const feed = useInfiniteQuery<Page>(() => ({
    queryKey: ['feed'],
    queryFn: ({ pageParam }) => fetch(\`https://example.test/f?p=\${pageParam}\`).then((r) => r.json()),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
  }))
  const save = useMutation<Todo>(addTodo.mutation())
  return (
    <Stack>
      <Text>{q.${name}${call} ? 'wait' : 'done'}</Text>
      <Text>{feed.${name}${call} ? 'wait' : 'done'}</Text>
      <Text>{save.${name}${call} ? 'wait' : 'done'}</Text>
      <Text>{'waiting: ' + q.${name}${call}}</Text>
    </Stack>
  )
}`

describe.each(['swift', 'kotlin'] as const)('pending on %s', (target) => {
  it.each(['()', ''])('`q.pending%s` lowers as `isPending` does', (call) => {
    const tanstack = transform(app('isPending', call), { target })
    const pending = transform(app('pending', call), { target })
    for (const name of ['q', 'feed', 'save']) expect(pending.code).toContain(`${name}.isPending`)
    expect(pending.code).toBe(tanstack.code)
    expect(pending.warnings).toEqual(tanstack.warnings)
  })
})
