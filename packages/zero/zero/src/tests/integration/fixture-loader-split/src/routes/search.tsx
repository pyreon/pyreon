// A page whose `validateSearch` is re-exported from its own module (#5085).
// The router calls it while MATCHING, so it must be on the record before the
// page chunk loads; the page module (its component, its own dependencies, its
// side-effect import) must still stay out of the entry chunk.
import '../shared/search-side-effect'
import { pageOnlyHelper } from '../shared/search-page-only'

export { validateSearch } from '../shared/search-params'

export default function Search() {
  return `SEARCH_ROUTE_MODULE_MARKER ${pageOnlyHelper()}`
}
