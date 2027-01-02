import { s } from '@pyreon/validate'
import { For } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
export const Book = s.object({ title: s.string() })
export type Book = { title: string }
export function L() {
  const rows = [1, 2]
  return (<Stack><For each={rows} by={(Book) => Book}>{(Book) => <Text>{String(Book)}</Text>}</For></Stack>)
}
