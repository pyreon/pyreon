// The islands-only entry of an app whose entry reads shared state itself (a
// colour mode, a store). Built only by `islands-only-shared-build.test.ts`,
// through `zero({ entryClient })`.
import * as islands from 'virtual:pyreon/islands-registry'
import { startClientLazy } from '../../../../client-lazy'
import { visits } from './shared-state'

visits.set(visits() + 1)

startClientLazy({
  routes: () => import('virtual:zero/routes'),
  islands,
  islandRoot: () => import('./island-root'),
})
