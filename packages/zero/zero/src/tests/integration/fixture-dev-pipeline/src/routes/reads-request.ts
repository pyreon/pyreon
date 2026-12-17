import { h } from '@pyreon/core'
import { currentRequest } from '@pyreon/server'

// #5135: the page reads the visitor's request while it renders, which marks
// the request per-visitor. Dev renders inside the request's handler scope, so
// its answer grants no shared caching, as in production.
export default function ReadsRequest() {
  const lang = currentRequest()?.headers.get('accept-language') ?? 'none'

  return h('p', { id: 'lang' }, `lang:${lang}`)
}
