import { h } from '@pyreon/core'

// Exports nothing but the page. Its layout has middleware, so mode 'auto'
// infers 'ssr' and the route must NOT prerender.
export default function Members() {
  return h('h1', null, 'MEMBERS_PAGE')
}
