/** REAL CHROMIUM run of `_shadow-root-cases.ts`: events are retargeted at a real shadow root only. */
import { describe, it } from 'vitest'
import { runShadowCase, runShadowClick, SHADOW_CASES, WAY_NAMES } from './_shadow-root-cases'

describe.each(SHADOW_CASES)('$name directly in a shadow root, in Chromium', (shadow) => {
  it.each(WAY_NAMES)('leaves when it is switched off, and with the page: %s', (way) => runShadowCase(shadow, way))
})

it.each(WAY_NAMES)('a click in a shadow root reaches its handler: %s', (way) => runShadowClick(way))
