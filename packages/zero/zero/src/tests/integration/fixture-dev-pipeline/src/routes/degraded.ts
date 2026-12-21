import { ErrorBoundary, h } from '@pyreon/core'

// #5185: a child throws; the boundary renders its fallback. Dev answers it
// `no-store` as production does, over the entry middleware's shared caching.
function Widget(): never {
  throw new Error('degraded widget failed')
}

export default function Degraded() {
  return h('main', null, h('h1', null, 'degraded'), h(ErrorBoundary, { fallback: () => h('p', { id: 'fb' }, 'fallback') }, h(Widget, null)))
}
