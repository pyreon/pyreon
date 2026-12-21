import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { put } from '../registry'

export function layout() {
  return h('div', { 'data-layout': 'root' }, h(RouterView, null))
}

/** The layout's own guard writes the request's state: the page's chain runs it again. */
export function guard() {
  put('layout', { shown: 'LAYOUT-STATE' })
  return true
}
