import { ErrorBoundary, h } from '@pyreon/core'

// #5185: a child throws while the page renders; the boundary shows its
// fallback. A loader keeps it 'ssr' in the other builds of this fixture; the
// test that prerenders it does so through a route rule.
function Widget(): never {
  throw new Error('DEGRADED_WIDGET_FAILED')
}

export default function Degraded() {
  return h('main', null, h('h1', null, 'DEGRADED_PAGE'), h(ErrorBoundary, { fallback: () => h('p', null, 'DEGRADED_FALLBACK') }, h(Widget, null)))
}

export async function loader() {
  return {}
}
