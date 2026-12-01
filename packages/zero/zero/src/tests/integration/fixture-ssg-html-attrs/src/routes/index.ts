import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'

// The #5002 repro: an SSG page that sets `<html lang>` through useHead.
export default function Home() {
  useHead({ title: 'Home', htmlAttrs: { lang: 'cs', class: 'theme-cs' }, bodyAttrs: { 'data-page': 'home' } })
  return h('h1', null, 'Home')
}
