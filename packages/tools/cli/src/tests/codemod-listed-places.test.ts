/** What the 0.60 codemods for zero and the router see but do not change: each place is listed, with what to do. */
import { describe, expect, it } from 'vitest'
import { applyCodemod } from '../codemods/apply'
import { linkUnify } from '../codemods/link-unify'
import type { Codemod } from '../codemods/types'
import { zeroOnePageCache } from '../codemods/zero-one-page-cache'
import { zeroRemoveI18nRouting } from '../codemods/zero-remove-i18n-routing'
import { zeroRevalidateHandler } from '../codemods/zero-revalidate-handler'
import { zeroSwitchLocale } from '../codemods/zero-switch-locale'

const listed = (codemod: Codemod, source: string, path = 'src/a.tsx') => applyCodemod(codemod, source, path).byHand.map(({ line, message }) => [line, message.split(/[:,]| is /)[0]])

describe('link-unify', () => {
  it('lists the exports of zero that are gone, however the file gets them', () => {
    expect(
      listed(
        linkUnify,
        `import { createLink, Link, type LinkRenderProps,
  prefetchRoute as warm } from '@pyreon/zero'
import * as Z from '@pyreon/zero'
export { createLink as make } from '@pyreon/zero/link'
Z.prefetchRoute('/a')
type P = Z.LinkRenderProps
const { createLink: c } = await import('@pyreon/zero')
`,
      ),
    ).toEqual([
      [1, '`createLink`'],
      [1, '`LinkRenderProps`'],
      [2, '`prefetchRoute(path)`'],
      [4, '`createLink`'],
      [5, '`prefetchRoute(path)`'],
      [6, '`LinkRenderProps`'],
      [7, '`createLink`'],
    ])
  })

  it('lists `<Z.Link href>`, and not one that has `to`', () => {
    expect(listed(linkUnify, `import * as Z from '@pyreon/zero'\nexport const A = () => <Z.Link href="/a">a</Z.Link>\nexport const B = () => <Z.Link to="/a" />\n`)).toEqual([[2, '`href` of this link']])
  })

  it('leaves the same names of other modules alone', () => {
    expect(listed(linkUnify, `import { createLink } from './link'\nimport { Link } from '@pyreon/zero'\nimport * as Z from 'other'\ncreateLink(Z.Link)\n<Z.Link href="/a" />\n`)).toEqual([])
  })
})

describe('zero-one-page-cache', () => {
  const FROM = `import { createISRHandler, createServer } from '@pyreon/zero/server'\n`

  it.each([
    ['options in a variable', `${FROM}const options = { routes }\nexport default createISRHandler(createServer(options), {})\n`],
    ['the server of another file', `import { createISRHandler } from '@pyreon/zero/server'\nimport { server } from './server'\nexport default createISRHandler(server, {})\n`],
  ])('lists what it does not rewrite: %s', (_, source) => {
    expect(listed(zeroOnePageCache, source, 'src/entry-server.ts')).toEqual([[1, '`createISRHandler` around `createServer`']])
  })

  it('lists nothing when it does it all, or around a `createHandler`', () => {
    expect(listed(zeroOnePageCache, `${FROM}export default createISRHandler(createServer({ routes }), {})\n`)).toEqual([])
    expect(listed(zeroOnePageCache, `import { createHandler } from '@pyreon/server'\nimport { createISRHandler } from '@pyreon/zero/server'\nexport default createISRHandler(createHandler({ App }), {})\n`)).toEqual([])
  })

  it('lists a `keepCacheFront` that is passed on', () => {
    expect(listed(zeroOnePageCache, `import { keepCacheFront } from '@pyreon/server'\nwrap(keepCacheFront)\n`)).toEqual([[1, '`keepCacheFront(fn']])
  })
})

describe('zero-remove-i18n-routing', () => {
  it('lists a use outside the plugins array, and nothing when it removed the call', () => {
    const from = `import { i18nRouting } from '@pyreon/zero/server'\n`
    expect(listed(zeroRemoveI18nRouting, `${from}const i18n = i18nRouting({})\nexport default { plugins: [i18n] }\n`, 'vite.config.ts')).toEqual([[1, '`i18nRouting`']])
    expect(listed(zeroRemoveI18nRouting, `${from}export default { plugins: [i18nRouting({})] }\n`, 'vite.config.ts')).toEqual([])
  })
})

describe('zero-switch-locale', () => {
  it('lists the ways to get it that it does not follow, and no other `setLocale`', () => {
    expect(
      listed(
        zeroSwitchLocale,
        `import * as zero from '@pyreon/zero'
import * as ambient from '@pyreon/ambient'
const { setLocale } = zero
zero['setLocale']('de', config)
zero.setLocale('de', config)
const { setLocale: other } = ambient
const { setLocale: lazy } = await import('@pyreon/zero')
;(await import('@pyreon/zero')).setLocale('de', config)
`,
      ),
    ).toEqual([3, 4, 7, 8].map((line) => [line, "zero's `setLocale(locale"]))
    expect(listed(zeroSwitchLocale, `import { setLocale } from '@pyreon/zero'\nsetLocale('de', config)\n`)).toEqual([])
  })
})

it('what changed as a whole is a note', () => {
  expect(zeroRevalidateHandler.note).toContain('`onRevalidate` is required')
  expect(linkUnify.note).toContain('spread')
})
