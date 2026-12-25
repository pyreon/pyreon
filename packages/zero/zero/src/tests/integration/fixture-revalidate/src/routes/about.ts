import { h } from '@pyreon/core'

export const renderMode = 'ssg'
export const revalidate = false

export default function About() {
  return h('main', null, 'about')
}
