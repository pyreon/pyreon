/** `zero-one-page-cache`: a second cache around `createServer` moves into it, and `keepCacheFront` becomes `wrapServer`. */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { zeroOnePageCache } from '../codemods/zero-one-page-cache'

const run = (source: string, path = 'src/entry-server.ts') => zeroOnePageCache.transform(source, path)
const ZERO = "import { createISRHandler, createServer } from '@pyreon/zero/server'\n"

/** Rewritten as expected, and a second run finds nothing. */
function expectRewrite(source: string, expected: string): void {
  expect(run(source)).toBe(expected)
  expect(run(expected)).toBeNull()
}

describe('createISRHandler around createServer', () => {
  it('in one expression', () => {
    expectRewrite(
      `${ZERO}export default createISRHandler(createServer({ routes, apiRoutes }), { revalidate: 60, store })\n`,
      "import { createServer } from '@pyreon/zero/server'\nexport default createServer({ routes, apiRoutes, config: { mode: 'isr', isr: { revalidate: 60, store } } })\n",
    )
  })

  it('a const of its own, as the docs of 0.59 have it: the names the app uses stay', () => {
    expectRewrite(
      `${ZERO}
const ssr = createServer({
  routes,
  apiRoutes,
})

export const isrHandler = createISRHandler(ssr, options)
export default isrHandler
`,
      `import { createServer } from '@pyreon/zero/server'


export const isrHandler = createServer({
  routes,
  apiRoutes, config: { mode: 'isr', isr: options },
})
export default isrHandler
`,
    )
  })

  it('a server with a config', () => {
    expectRewrite(
      `${ZERO}export default createISRHandler(createServer({ routes, config: { base: '/app/' } }), isr)\n`,
      "import { createServer } from '@pyreon/zero/server'\nexport default createServer({ routes, config: { mode: 'isr', isr: isr, base: '/app/' } })\n",
    )
    expectRewrite(
      `${ZERO}export default createISRHandler(createServer({ config: {}, routes }), isr)\n`,
      "import { createServer } from '@pyreon/zero/server'\nexport default createServer({ config: { mode: 'isr', isr: isr }, routes })\n",
    )
  })

  it('an import of its own goes with it', () => {
    expectRewrite(
      "import { createISRHandler } from '@pyreon/zero/server'\nimport { createServer } from '@pyreon/zero/server'\nexport default createISRHandler(createServer({}), isr)\n",
      "import { createServer } from '@pyreon/zero/server'\nexport default createServer({ config: { mode: 'isr', isr: isr } })\n",
    )
  })

  it.each([
    ['options from elsewhere', 'export default createISRHandler(createServer(options), isr)'],
    ['a spread', 'export default createISRHandler(createServer({ ...options, routes }), isr)'],
    ['a config from elsewhere', 'export default createISRHandler(createServer({ routes, config }), isr)'],
    ['a config with a spread', 'export default createISRHandler(createServer({ routes, config: { ...config } }), isr)'],
    ['a config with a cache', 'export default createISRHandler(createServer({ routes, config: { isr: { revalidate: 5 } } }), isr)'],
    ['a config with a mode', "export default createISRHandler(createServer({ routes, config: { mode: 'ssr' } }), isr)"],
    ['a server that something else uses', 'const server = createServer({ routes })\nserver(warmUp)\nexport default createISRHandler(server, isr)'],
    ['an exported server', 'export const server = createServer({ routes })\nexport default createISRHandler(server, isr)'],
    ['a function around the server', 'export default createISRHandler((req) => server(req), isr)'],
    ['another handler too', 'const widget = createISRHandler(render, isr)\nexport default createISRHandler(createServer({ routes }), isr)'],
    ['a use that is no call', 'export { createISRHandler }\nexport default createISRHandler(createServer({ routes }), isr)'],
  ])('%s: left to the build, which says what to write', (_name, code) => {
    expect(run(`${ZERO}${code}\n`)).toBeNull()
  })

  it('functions of these names from elsewhere, or renamed ones, are left alone', () => {
    expect(run("import { createISRHandler, createServer } from './own'\nexport default createISRHandler(createServer({}), isr)\n")).toBeNull()
    expect(run("import { createISRHandler as cached, createServer } from '@pyreon/zero/server'\nexport default cached(createServer({}), isr)\n")).toBeNull()
  })
})

describe('keepCacheFront', () => {
  it('becomes wrapServer, with the server first', () => {
    expectRewrite(
      `import { createHandler, keepCacheFront } from '@pyreon/server'
const logged = keepCacheFront((req: Request) => {
  log(req.url)
  return handler(req)
}, handler)
`,
      `import { createHandler, wrapServer } from '@pyreon/server'
const logged = wrapServer(handler, (req: Request) => {
  log(req.url)
  return handler(req)
})
`,
    )
  })

  it('is left alone when it is not only called', () => {
    expect(run("import { keepCacheFront } from '@pyreon/server'\nexport const forward = keepCacheFront\n")).toBeNull()
    expect(run("import { keepCacheFront } from '@pyreon/server'\nconst a = keepCacheFront(...both)\n")).toBeNull()
  })
})

it('runs on an upgrade across 0.60', () => {
  expect(CODEMODS).toContain(zeroOnePageCache)
  expect(selectCodemods('0.59.1', '0.60.0')).toContain(zeroOnePageCache)
  expect(selectCodemods('0.60.0', '0.61.0')).not.toContain(zeroOnePageCache)
})
