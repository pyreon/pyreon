// Only `search` (+ the page): the documented typed-search shape.
import { defineSearch } from '@pyreon/router'

export const search = defineSearch((raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') }))

export default function Search() {
  return null
}
