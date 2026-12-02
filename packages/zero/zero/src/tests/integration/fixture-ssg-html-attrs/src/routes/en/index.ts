import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'

export default function English() {
  useHead({ title: 'English', htmlAttrs: { lang: 'en' } })
  return h('h1', null, 'English')
}
