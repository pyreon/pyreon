import { h } from '@pyreon/core'
import { MissingPart, Widget } from '../widget'

// Both on one page: the app's notFound(), and a widget that can crash.
export default function Half() {
  return h('main', null, h(Widget, null), h(MissingPart, null))
}
