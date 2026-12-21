import { h } from '@pyreon/core'

// #5185: the page throws; the route's own error page (its `error` export)
// stands in for it and the answer is a 500, in dev as in production.
export default function RouteError(): never {
  throw new Error('route page failed')
}

export function error(props: { error: unknown }) {
  return h('p', { id: 'route-error' }, `route error page: ${(props.error as Error).message}`)
}
