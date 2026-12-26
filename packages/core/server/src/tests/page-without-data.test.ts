/**
 * @vitest-environment happy-dom
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { startClient } from '../client'
import { pageWithoutDataSuite } from './page-without-data.cases'

pageWithoutDataSuite({
  name: '@pyreon/server startClient',
  start: ({ routes, layout, container }) => startClient({ App: () => h(layout, null, h(RouterView, null)), routes, container }),
  stopped: 'nothing',
})
