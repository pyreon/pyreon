import { h } from '@pyreon/core'
import { defineSearch, useSearch } from '@pyreon/router'

export const search = defineSearch((raw: Record<string, string>) => ({ page: Number(raw.page ?? 1) }))

export default function List() {
  const current = useSearch<typeof search>()

  return h('h1', null, () => `page ${current().page}`)
}
