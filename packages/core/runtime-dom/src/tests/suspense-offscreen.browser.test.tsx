/** REAL CHROMIUM run of `_suspense-offscreen-cases.ts`: happy-dom is not trusted with tables, SVG and moved nodes. */
import { describe, it } from 'vitest'
import { OFFSCREEN_CASES, runOffscreenCase } from './_suspense-offscreen-cases'

describe.each(OFFSCREEN_CASES)('$name that changes while <Suspense> waits, in Chromium', (offscreen) => {
  it('is there once, in its newest form', () => runOffscreenCase(offscreen, true))
  it('leaves nothing when the page goes before it was shown', () => runOffscreenCase(offscreen, false))
})
