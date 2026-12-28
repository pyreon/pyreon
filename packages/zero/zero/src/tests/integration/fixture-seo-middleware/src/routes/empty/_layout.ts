import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

/** A folder without a page: the sitemap does not list it. */
export function layout() {
  return h('section', null, h(RouterView, null))
}
