import { h } from '@pyreon/core'
import { Image, Meta } from '@pyreon/zero'
import hero from '../hero.png?optimize'

export default function Home() {
  return h('main', null, h(Meta, { title: 'Home', ogTemplate: 'card' }), h(Image, { ...hero, alt: 'Hero', priority: true }))
}
