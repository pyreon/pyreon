import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'

export default function NotFound() {
  useHead({ title: 'Not found', htmlAttrs: { lang: 'de' } })
  return h('p', null, 'not found')
}
