/** Cases that the React and the Preact layer share: see `@pyreon/test-utils/compat`. */
import {
  apiCases,
  browserStateCases,
  classCases,
  type CompatLayer,
  elementCases,
  hookCases,
  instanceCases,
  nativeCases,
  useCases,
} from '@pyreon/test-utils/compat'
import { createRoot, hydrateRoot, unstable_batchedUpdates } from '../dom'
import * as react from '../index'

const layer = {
  ...react,
  name: 'react',
  h: react.createElement as CompatLayer['h'],
  root: createRoot,
  hydrate: hydrateRoot,
  unstable_batchedUpdates,
}

describe('react-compat', () => {
  instanceCases(layer)
  hookCases(layer)
  classCases(layer)
  elementCases(layer)
  nativeCases(layer)
  apiCases(layer)
  useCases(layer)
  browserStateCases(layer)
})
