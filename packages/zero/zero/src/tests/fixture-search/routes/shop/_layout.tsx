// A LAYOUT's `search` applies to every page under it (the router
// resolves it leaf-to-root).
import { h } from '@pyreon/core'
import { defineSearch, RouterView } from '@pyreon/router'

export const search = defineSearch((raw: Record<string, string>) => ({ sort: raw.sort === 'desc' ? 'desc' : 'asc' }))

export function layout() {
  return h('section', null, h(RouterView, null))
}
