// The schema is a chunk of its own, next to the chunk of the page.
import { lazySearch } from '@pyreon/router'

export const search = lazySearch(() => import('../shared/schema').then((m) => m.schema))

export default function Late() {
  return null
}
