import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'

export const hydrate = 'islands'

export default function IslandsOnly() {
  useHead({ title: 'Static', htmlAttrs: { lang: 'sk' } })
  return h('p', null, 'static page')
}
