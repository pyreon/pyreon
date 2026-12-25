/** happy-dom run of `_shadow-root-cases.ts`; the server's HTML in the cases is checked here. */
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { runShadowCase, runShadowClick, SHADOW_CASES, WAY_NAMES } from './_shadow-root-cases'

describe.each(SHADOW_CASES)('$name directly in a shadow root', (shadow) => {
  it('is what the server writes', async () => {
    expect(await renderToString(shadow.page(() => true) as never)).toBe(shadow.on)
  })

  it.each(WAY_NAMES)('leaves when it is switched off, and with the page: %s', (way) => runShadowCase(shadow, way))
})

it.each(WAY_NAMES)('a click in a shadow root reaches its handler: %s', (way) => runShadowClick(way))
