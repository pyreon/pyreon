import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { routes } from 'virtual:zero/routes'

// An answer of the app's own, without `createServer`.
export default createHandler({ App: () => h(RouterView, null), routes })
