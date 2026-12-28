/**
 * @vitest-environment happy-dom
 */
import { pageWithoutDataSuite } from '../../../../core/server/src/tests/page-without-data.cases'
import { startClient } from '../client'

pageWithoutDataSuite({
  name: '@pyreon/zero startClient',
  start: ({ routes, layout }) => startClient({ routes, layout }),
  stopped: 'the markup',
})
