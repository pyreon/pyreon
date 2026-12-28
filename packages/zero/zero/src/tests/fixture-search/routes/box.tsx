// A `search` that has nothing to do with the address.
import { signal } from '@pyreon/reactivity'

export const search = signal('')
export const loader = async ({ query }: { query: Record<string, string> }) => query

export default function Box() {
  return null
}
