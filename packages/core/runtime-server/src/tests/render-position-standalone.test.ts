/**
 * `render-position.ts` on its own, before the renderer installs its reader:
 * `_renderPosition` reports no position (the module is safe to import from
 * `@pyreon/runtime-server/internal` without the renderer).
 */
import { _renderPosition } from '../render-position'

describe('_renderPosition without the renderer', () => {
  it('has no position until a renderer installs its reader', () => {
    expect(_renderPosition()).toBeUndefined()
  })
})
