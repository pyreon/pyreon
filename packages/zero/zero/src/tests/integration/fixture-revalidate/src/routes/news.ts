import { h } from '@pyreon/core'

export const renderMode = 'ssg'
export const revalidate = 60

export default function News() {
  return h('main', null, 'news')
}
