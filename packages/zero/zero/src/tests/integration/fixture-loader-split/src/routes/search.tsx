// A page with `validateSearch` (#5085). The router calls it while MATCHING, so
// it must be on the record before the page chunk loads, and the page module
// (its component, its own dependencies, its side-effect import) must still
// stay out of the entry chunk.
import '../shared/search-side-effect'
import { pageOnlyHelper } from '../shared/search-page-only'
import { clampPage } from '../shared/search-schema'

const PAGE_SIZE_DEFAULT = 20

export const validateSearch = (raw: Record<string, string>) => ({
  page: clampPage(raw.page),
  size: Number(raw.size ?? PAGE_SIZE_DEFAULT),
  marker: 'VALIDATE_SEARCH_MARKER',
})

export default function Search() {
  return `SEARCH_ROUTE_MODULE_MARKER ${pageOnlyHelper()}`
}
