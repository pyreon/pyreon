// `<pkg>/jsx-dev-runtime` is built from `src/jsx-dev-runtime.ts` (the build
// derives each entry from its export key). In dev, OXC's automatic runtime
// imports `jsxDEV` from the JSX source, so the dev entry must export it.
// #4283: the published entry had no `jsxDEV`, and `vite` dev failed for every
// consumer. It is `jsx` with the place of the code, so what it makes is the same.
import * as dev from '../jsx-dev-runtime'
import * as prod from '../jsx-runtime'

describe('jsx-dev-runtime', () => {
  it('exports jsx, jsxs and Fragment from the production runtime, and a jsxDEV that gives the same', () => {
    const props = { class: 'a', children: 'b' }
    expect(dev.jsxDEV('p', props, 'c', false, { fileName: '/src/app.tsx' })).toEqual(prod.jsx('p', props, 'c'))
    expect(dev.jsx).toBe(prod.jsx)
    expect(dev.jsxs).toBe(prod.jsxs)
    expect(dev.Fragment).toBe(prod.Fragment)
  })
})
