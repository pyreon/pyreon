import { h } from '@pyreon/core'
import { notFound } from '@pyreon/router'

export const loader = async () => notFound()

export default function Old() {
  return h('main', null, 'OLD_PAGE')
}
