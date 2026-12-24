import { h } from '@pyreon/core'
import { notFound, NotFoundBoundary } from '@pyreon/router'

// The app's own answer: at run time this page is a 404.
function Missing(): never {
  notFound()
}

export default function Gone() {
  return h(NotFoundBoundary, { fallback: () => h('p', null, 'GONE_FALLBACK') }, h(Missing, null))
}
