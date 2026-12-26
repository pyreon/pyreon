import { ErrorBoundary, h } from '@pyreon/core'
import { notFound, NotFoundBoundary } from '@pyreon/router'

function Crash() {
  if (process.env.PYREON_TEST_BROKEN_WIDGET === '1') throw new Error('WIDGET_CRASHED')

  return h('p', null, 'WIDGET')
}

/** Crashes inside an <ErrorBoundary> when PYREON_TEST_BROKEN_WIDGET is 1. */
export function Widget() {
  return h(ErrorBoundary, { fallback: () => h('p', null, 'WIDGET_FALLBACK') }, h(Crash, null))
}

function Missing(): never {
  notFound()
}

/** A part the app answers with notFound(). */
export function MissingPart() {
  return h(NotFoundBoundary, { fallback: () => h('p', null, 'PART_NOT_FOUND') }, h(Missing, null))
}
