/** `<Controls>` with live props in a compiled page: where the box is, and whether its buttons still work under a real mouse. */
// pyreon-lint-disable-file pyreon/no-signal-in-props -- the config of the browser tests compiles this file, as an app is compiled
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Controls } from '../components/controls'
import { Flow } from '../components/flow-component'
import { MiniMap } from '../components/minimap'
import { createFlow } from '../flow'

it('moves, shows and hides its buttons, and every button works before and after', async () => {
  const flow = createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: {} }], edges: [] })
  const right = signal(false)
  const lock = signal(false)
  const label = signal('Export')
  const { container, unmount } = mountInBrowser(
    <div style="width: 600px; height: 400px;">
      <Flow instance={flow}>
        <Controls position={right() ? 'top-right' : 'bottom-left'} showLock={lock()} showZoomOut={!lock()}>
          <button type="button">{label()}</button>
        </Controls>
        <MiniMap />
      </Flow>
    </div>,
  )
  const canvas = query<HTMLElement>(container, '.pyreon-flow').getBoundingClientRect()
  const box = query<HTMLElement>(container, '.pyreon-flow-controls')
  const button = (name: string) => query<HTMLButtonElement>(box, `button[aria-label="${name}"]`)
  const texts = () => [...box.querySelectorAll('button')].map((it) => it.getAttribute('aria-label') ?? it.textContent)
  const zoomIn = button('Zoom in')

  expect(box.getBoundingClientRect().left).toBeCloseTo(canvas.left + 10, 0)
  expect(box.getBoundingClientRect().bottom).toBeCloseTo(canvas.bottom - 10, 0)
  expect(texts()).toEqual(['Zoom in', 'Zoom out', 'Fit view', 'Export'])
  await userEvent.click(zoomIn)
  expect(flow.zoom()).toBeCloseTo(1.2)

  right.set(true)
  lock.set(true)
  label.set('Save')
  expect(box.getBoundingClientRect().right).toBeCloseTo(canvas.right - 10, 0)
  expect(box.getBoundingClientRect().top).toBeCloseTo(canvas.top + 10, 0)
  expect(texts()).toEqual(['Zoom in', 'Fit view', 'Lock the canvas', 'Save'])
  expect(button('Zoom in')).toBe(zoomIn)
  await userEvent.click(zoomIn)
  expect(flow.zoom()).toBeCloseTo(1.44)
  await userEvent.click(button('Lock the canvas'))
  expect(flow.config.pannable).toBe(false)

  lock.set(false)
  await userEvent.click(button('Zoom out'))
  expect(flow.zoom()).toBeCloseTo(1.2)
  expect(box.textContent).toContain('120%')
  unmount()
})
