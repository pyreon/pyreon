// The validator of `routes/search.tsx`, in its own module (the recommended
// shape: the route re-exports it, so the split never reads the page).
import { clampPage } from './search-schema'

const PAGE_SIZE_DEFAULT = 20

export const validateSearch = (raw: Record<string, string>) => ({
  page: clampPage(raw.page),
  size: Number(raw.size ?? PAGE_SIZE_DEFAULT),
  marker: 'VALIDATE_SEARCH_MARKER',
})
