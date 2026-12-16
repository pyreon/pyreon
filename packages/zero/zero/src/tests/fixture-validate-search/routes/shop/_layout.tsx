// A LAYOUT's `validateSearch` applies to every page under it (the router
// resolves it leaf-to-root).
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

export const validateSearch = (raw: Record<string, string>) => ({ sort: raw.sort === 'desc' ? 'desc' : 'asc' })

export function layout() {
  return h('section', null, h(RouterView, null))
}
