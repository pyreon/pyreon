import { h } from '@pyreon/core'
import { notFound } from '@pyreon/router'
import { put } from '../registry'

export default function Secret() {
  return h('h1', null, 'SECRET-PAGE')
}

/** Writes the request's state, then denies: none of it may reach the not-found page. */
export function guard() {
  put('secret', { value: 'PROJECT-SECRET' })
  return notFound()
}
