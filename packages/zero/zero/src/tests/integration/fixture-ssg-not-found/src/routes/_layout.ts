import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

export function layout() {
  return h('div', null, h('header', null, 'SITE_LAYOUT'), h(RouterView, null))
}
