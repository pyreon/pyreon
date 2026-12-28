import { h } from '@pyreon/core'

export const renderMode = 'isr'
export const revalidate = 60

let renders = 0

export default function Post() {
  return h('main', null, `render ${++renders}`)
}
