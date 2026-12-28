import { h } from '@pyreon/core'
import { MissingPart, Widget } from '../widget'

export default function NotFoundPage() {
  return h('main', null, h('h1', null, 'NOT_FOUND_PAGE'), h(Widget, null), h(MissingPart, null))
}
