import { resetScope } from '@pyreon/reactivity'
import { afterEach, expect, it, vi } from 'vitest'
import { paint } from '../engine/canvas-web'
import type { ChartPattern, DrawCmd } from '../engine/types'

afterEach(() => vi.unstubAllGlobals())

it('a pattern image of the user who left is not kept', async () => {
  const made: string[] = []
  vi.stubGlobal(
    'Image',
    class {
      complete = false

      set src(url: string) {
        made.push(url)
      }
    },
  )
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as CanvasRenderingContext2D
  const pattern: ChartPattern = { kind: 'image', image: 'blob:avatar-of-A', color: '#000', spacing: 10, width: 10 }
  const cmd: DrawCmd = { kind: 'rect', rect: { x: 0, y: 0, w: 10, h: 10 }, fill: '#fff', pattern }
  const draw = () => paint(context, [cmd], 10, 10, 'sans-serif')

  draw()
  draw()
  expect(made).toEqual(['blob:avatar-of-A'])
  await resetScope('user')
  draw()
  expect(made).toHaveLength(2)
})
