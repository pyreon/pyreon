import { h, reportError } from '@pyreon/core'

// #5135: an error reported while the page renders reaches the error handler
// the request's middleware registered (dev renders inside the pipeline's
// handler scope, as production does).
export default function Report() {
  reportError({ component: 'Report', phase: 'render', error: new Error('reported while the page rendered'), timestamp: Date.now() })

  return h('p', { id: 'report' }, 'reported')
}
