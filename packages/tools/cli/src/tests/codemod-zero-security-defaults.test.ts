/**
 * `zero-security-defaults`: zero 0.60 sends the security headers and compresses
 * by default, so `createServer`'s `middleware` list loses `securityHeaders()`
 * and `compressionMiddleware()`, and compression options move to the config.
 */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { applyCodemod } from '../codemods/apply'
import { zeroSecurityDefaults } from '../codemods/zero-security-defaults'

const run = (src: string, path = 'src/entry-server.ts') => zeroSecurityDefaults.transform(src, path)
const SERVER = `import { createServer } from '@pyreon/zero/server'\n`

describe('zero-security-defaults', () => {
  it('migrates the server entry create-zero wrote before 0.60', () => {
    const src = `import { securityHeaders, varyEncoding } from '@pyreon/zero/cache'
import { createServer } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  config: {
    ssr: { mode: 'string' },
  },
  // Both middleware only add headers.
  middleware: [securityHeaders(), varyEncoding()],
})
`
    expect(run(src)).toBe(`import { varyEncoding } from '@pyreon/zero/cache'
import { createServer } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  config: {
    ssr: { mode: 'string' },
  },
  // Both middleware only add headers.
  middleware: [varyEncoding()],
})
`)
  })

  it('moves compression options into the config the app has, in its layout', () => {
    const src = `import { compressionMiddleware } from '@pyreon/zero/compression'
${SERVER}
export default createServer({
  routes,
  config: {
    ssr: { mode: 'string' },
  },
  middleware: [
    logger(),
    compressionMiddleware({ threshold: 512, filter: (req) => !req.url.includes('/csrf') }),
  ],
})
`
    expect(run(src)).toBe(`${SERVER}
export default createServer({
  routes,
  config: {
    ssr: { mode: 'string' },
    compression: { threshold: 512, filter: (req) => !req.url.includes('/csrf') },
  },
  middleware: [
    logger(),
  ],
})
`)
  })

  it('writes a config when the app has none, and drops the empty list', () => {
    const src = `import { compressionMiddleware } from '@pyreon/zero/compression'\nimport { securityHeaders } from '@pyreon/zero/cache'\n${SERVER}`
    expect(run(`${src}createServer({ routes, middleware: [securityHeaders(), compressionMiddleware(OPTS)] })\n`)).toBe(
      `${SERVER}createServer({ routes, config: { compression: OPTS } })\n`,
    )
    expect(run(`${src}createServer({\n  routes,\n  middleware: [auth, compressionMiddleware(OPTS), securityHeaders()],\n})\n`)).toBe(
      `${SERVER}createServer({\n  routes,\n  config: { compression: OPTS },\n  middleware: [auth],\n})\n`,
    )
  })

  it('drops an empty list on its own line, and as the last or only property', () => {
    const src = `import { securityHeaders } from '@pyreon/zero/cache'\n${SERVER}`
    expect(run(`${src}createServer({\n  routes,\n  middleware: [securityHeaders()],\n  apiRoutes,\n})\n`)).toBe(
      `${SERVER}createServer({\n  routes,\n  apiRoutes,\n})\n`,
    )
    expect(run(`${src}createServer({ routes, middleware: [securityHeaders()] })\n`)).toBe(`${SERVER}createServer({ routes })\n`)
    expect(run(`${src}createServer({ middleware: [securityHeaders()], routes })\n`)).toBe(`${SERVER}createServer({ routes })\n`)
  })

  it('follows aliases and treats an empty options object as no options', () => {
    expect(
      run(
        `import { securityHeaders as sec } from '@pyreon/zero/cache'\nimport { compressionMiddleware as gz } from '@pyreon/zero/compression'\nimport { createServer as cs } from '@pyreon/zero/server'\ncs({ config, middleware: [a, sec(), gz({})] })\n`,
      ),
    ).toBe(`import { createServer as cs } from '@pyreon/zero/server'\ncs({ config, middleware: [a] })\n`)
  })

  it('keeps an import that is still used', () => {
    const src = `import { securityHeaders } from '@pyreon/zero/cache'\nimport { createHandler } from '@pyreon/server'\n${SERVER}`
    const other = `createHandler({ App, middleware: [securityHeaders()] })\n`
    expect(run(`${src}${other}createServer({ middleware: [securityHeaders(), a] })\n`)).toBe(
      `${src}${other}createServer({ middleware: [a] })\n`,
    )
  })

  it('leaves what it cannot place or prove', () => {
    const sec = `import { securityHeaders } from '@pyreon/zero/cache'\n${SERVER}`
    const gz = `import { compressionMiddleware } from '@pyreon/zero/compression'\n${SERVER}`
    // Not written inline.
    expect(run(`${sec}const middleware = [securityHeaders()]\ncreateServer({ routes, middleware })\n`)).toBeNull()
    expect(run(`${sec}createServer({ middleware: [compose(securityHeaders(), a)] })\n`)).toBeNull()
    // Options with no place to go: a config variable, a spread, two calls.
    expect(run(`${gz}createServer({ config, middleware: [compressionMiddleware({ threshold: 1 })] })\n`)).toBeNull()
    expect(run(`${gz}createServer({ ...base, middleware: [compressionMiddleware({ threshold: 1 })] })\n`)).toBeNull()
    expect(run(`${gz}createServer({ middleware: [compressionMiddleware(A), compressionMiddleware(B)] })\n`)).toBeNull()
    expect(run(`${gz}createServer({ middleware: [compressionMiddleware(...args)] })\n`)).toBeNull()
    // The app decided already.
    expect(run(`${sec}createServer({ config: { security: false }, middleware: [securityHeaders()] })\n`)).toBeNull()
    expect(run(`${gz}createServer({ config: { compression: false }, middleware: [compressionMiddleware()] })\n`)).toBeNull()
    // Not zero's functions, or a server without the defaults.
    expect(run(`import { securityHeaders } from './mine'\n${SERVER}createServer({ middleware: [securityHeaders()] })\n`)).toBeNull()
    expect(
      run(`import { securityHeaders } from '@pyreon/zero/cache'\nimport { createHandler } from '@pyreon/server'\ncreateHandler({ middleware: [securityHeaders()] })\n`),
    ).toBeNull()
  })

  it('is idempotent', () => {
    const once = run(
      `import { securityHeaders } from '@pyreon/zero/cache'\nimport { compressionMiddleware } from '@pyreon/zero/compression'\n${SERVER}createServer({ middleware: [a, securityHeaders(), compressionMiddleware({ threshold: 1 })] })\n`,
    )!
    expect(once).toBe(`${SERVER}createServer({ config: { compression: { threshold: 1 } }, middleware: [a] })\n`)
    expect(run(once)).toBeNull()
  })

  describe('lists by hand, with its line,', () => {
    const SEC = `import { securityHeaders } from '@pyreon/zero/cache'\n`
    const GZ = `import { compressionMiddleware } from '@pyreon/zero/compression'\n`
    const listed = (src: string, path = 'src/entry-server.ts') =>
      applyCodemod(zeroSecurityDefaults, src, path).byHand.map(({ line, message }) => [line, message.split(':')[0]])

    it.each([
      ['a list that another file gives the server', `${SEC}export const middleware = [\n  securityHeaders(),\n]\n`, [[3, '`securityHeaders()`']]],
      ['a list in a variable', `${SEC}${SERVER}const middleware = [securityHeaders()]\ncreateServer({ routes, middleware })\n`, [[3, '`securityHeaders()`']]],
      ['one inside `compose(...)`', `${SEC}${SERVER}createServer({ middleware: [compose(securityHeaders(), a)] })\n`, [[3, '`securityHeaders()`']]],
      ["one that the app's own middleware calls", `${GZ}const gzip = compressionMiddleware()\nexport const mine = (ctx) => gzip(ctx)\n`, [[2, '`compressionMiddleware()`']]],
      ['one of a route', `${SEC}export const middleware = securityHeaders()\n`, [[2, '`securityHeaders()`']]],
      ['options it cannot place', `${GZ}${SERVER}createServer({ config, middleware: [compressionMiddleware({ threshold: 1 })] })\n`, [[3, '`compressionMiddleware()`']]],
      ['one next to a setting', `${GZ}${SERVER}createServer({ config: { compression: {} }, middleware: [compressionMiddleware()] })\n`, [[3, '`compressionMiddleware()`']]],
      ['a use that is no call', `${SEC}export { securityHeaders }\nregister(securityHeaders)\n`, [[2, '`securityHeaders()`'], [3, '`securityHeaders()`']]],
      ['an export of it', `export { securityHeaders } from '@pyreon/zero/cache'\n`, [[1, '`securityHeaders()`']]],
      ['one of a namespace', `import * as cache from '@pyreon/zero/cache'\ncache.securityHeaders()\n`, [[2, '`securityHeaders()`']]],
    ])('%s', (_, src, places) => {
      expect(listed(src)).toEqual(places)
    })

    it('what stays beside a call it removed', () => {
      const src = `${SEC}${SERVER}const other = [securityHeaders()]\ncreateServer({ routes, middleware: [securityHeaders()] })\n`
      expect(run(src)).toBe(`${SEC}${SERVER}const other = [securityHeaders()]\ncreateServer({ routes })\n`)
      expect(listed(src)).toEqual([[3, '`securityHeaders()`']])
    })

    it.each([
      ['a call it removed', `${SEC}${GZ}${SERVER}createServer({ middleware: [a, securityHeaders(), compressionMiddleware({ threshold: 1 })] })\n`],
      ['the middleware of a `createHandler`', `${SEC}import { createHandler } from '@pyreon/server'\ncreateHandler({ App, middleware: [securityHeaders()] })\n`],
      ['headers the app sends itself', `${SEC}${SERVER}createServer({ config: { security: false }, middleware: [compose(securityHeaders(), a)] })\n`],
      ['a function of the same name', `import { securityHeaders } from './mine'\nsecurityHeaders()\n`],
      ['a parameter of the same name', `${SEC}export const f = (securityHeaders) => securityHeaders()\n`],
      ['an import that nothing uses', SEC],
      ['the other exports', `import { varyEncoding } from '@pyreon/zero/cache'\n// securityHeaders() is gone\nvaryEncoding()\n`],
    ])('but not %s', (_, src) => {
      expect(listed(src)).toEqual([])
    })

    it('says which setting owns it', () => {
      const [place] = applyCodemod(zeroSecurityDefaults, `${GZ}const list = [compressionMiddleware()]\n`, 'src/list.ts').byHand
      expect(place!.message).toContain('`compression: false`')
    })
  })

  it('is registered and selected for an upgrade that crosses 0.60.0', () => {
    expect(CODEMODS).toContain(zeroSecurityDefaults)
    expect(selectCodemods('0.59.1', '0.60.0')).toContain(zeroSecurityDefaults)
    expect(selectCodemods('0.60.0', '0.60.1')).not.toContain(zeroSecurityDefaults)
  })
})
