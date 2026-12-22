import { h } from '@pyreon/core'
import { notFound } from '@pyreon/router'
import { put } from '../registry'

export default function Secret() {
  return h('h1', null, 'SECRET-PAGE')
}

/** Writes the request's state, then denies: the write is part of the not-found page (one run). */
export function guard() {
  put('secret', { value: 'PROJECT-SECRET' })
  return notFound()
}
