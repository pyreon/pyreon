import { h } from '@pyreon/core'

// A page that reaches no duplicate: the build still prerenders it.
export default function Ok() {
  return h('p', null, 'ok page')
}
