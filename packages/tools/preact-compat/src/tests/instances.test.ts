/** Cases that the React and the Preact layer share: see `@pyreon/test-utils/compat`. */
import {
  apiCases,
  browserStateCases,
  classCases,
  compatAct,
  type CompatLayer,
  elementCases,
  hookCases,
  instanceCases,
  nativeCases,
  useCases,
} from '@pyreon/test-utils/compat'
import * as preact from '../compat'

const layer = {
  ...preact,
  name: 'preact',
  h: preact.createElement as CompatLayer['h'],
  root: (el: Element) => ({
    render: (view: Parameters<typeof preact.render>[0]) => preact.render(view, el),
    unmount: () => preact.render(null, el),
  }),
  hydrate: (el: Element, view: Parameters<typeof preact.render>[0]) => preact.hydrate(view, el),
  act: compatAct,
}

describe('preact-compat', () => {
  instanceCases(layer)
  hookCases(layer)
  classCases(layer)
  elementCases(layer)
  nativeCases(layer)
  apiCases(layer)
  useCases(layer)
  browserStateCases(layer)
})
