import { useFetch } from '@pyreon/hooks'
import { Stack, Text } from '@pyreon/primitives'

type Item = { id: number }
const BODY = 'x'
const verb = 'post'
const auth = 'token'

// Every request-init shape that lowers: literals and constants are baked, a body can be an expression.
export function Requests() {
  const post = useFetch<Item>('/api/items', { method: 'post', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } })
  const put = useFetch<Item>('/api/items/1', { method: 'PUT' })
  const hdr = useFetch<Item>('/api/h', { headers: { Authorization: 'Bearer x', 'X-Dynamic': auth } })
  const dynMethod = useFetch<Item>('/api/m', { method: verb })
  const dynBody = useFetch<Item>('/api/b', { method: 'POST', body: BODY })
  const unknown = useFetch<Item>('/api/u', { credentials: 'include', signal: undefined })
  return <Stack><Text>{String(post.data()) + String(put.data()) + String(hdr.data()) + String(dynMethod.data()) + String(dynBody.data()) + String(unknown.data())}</Text></Stack>
}
