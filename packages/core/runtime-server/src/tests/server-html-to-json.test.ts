// @vitest-environment node
/** What JSX compiles to on the server is not data: in JSON it is `null`, not an object with its HTML. */
import { expect, it } from 'vitest'
import { _ssr, _ssrDeferred } from '../index'

it('compiled JSX is `null` in JSON', () => {
  const html = _ssr(['<b>1</b>'])
  const deferred = _ssrDeferred(() => html as never)
  expect(JSON.stringify({ html, deferred, rows: [html] })).toBe('{"html":null,"deferred":null,"rows":[null]}')
})
