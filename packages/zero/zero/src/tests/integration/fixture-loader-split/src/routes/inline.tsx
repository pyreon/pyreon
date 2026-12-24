// An INLINE `search` next to page-only code: the split module keeps
// the validator and the constant it reads; the page and its import stay in
// the page chunk.
import { defineSearch } from '@pyreon/router'
import { pageOnlyHelper } from '../shared/search-page-only'

const SORTS = ['asc', 'desc']
SORTS.push('INLINE_VALIDATE_MARKER')

export const search = defineSearch((raw) => ({
  sort: SORTS.includes(raw.sort ?? '') ? raw.sort : 'asc',
}))

export default function Inline() {
  return `INLINE_ROUTE_MODULE_MARKER ${pageOnlyHelper()}`
}
