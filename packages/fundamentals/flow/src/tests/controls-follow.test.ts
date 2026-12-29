/**
 * `<Controls>` follows its props after mount: the page then looks like a page mounted with the new value, written as JSX
 * (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`). What stays is the same element.
 */
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mountReactive } from '@pyreon/test-utils'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { Controls } from '../components/controls'
import { Flow } from '../components/flow-component'
import { createFlow } from '../flow'
import type { ControlsProps } from '../types'

const flowOf = () => createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: {} }], edges: [] })

const inFlow: ComponentFn = (props) => h(Flow, { instance: flowOf() }, h(Controls, props))

it('follows every prop', async () => {
  const samples: Samples<ControlsProps> = {
    instance: 'the flow that it controls, taken once',
    showZoomIn: [true, false],
    showZoomOut: [true, false],
    showFitView: [true, false],
    showLock: [true, false],
    position: ['top-left', 'bottom-right'],
    children: ['one', 'two'],
  }
  expect(summary(await follows<ControlsProps>(inFlow, samples))).toEqual([])
})

it('keeps the element and the focus of a button while the others change', () => {
  const only = signal(false)
  const controls = h(Controls, {
    get showZoomOut() {
      return !only()
    },
    get showLock() {
      return only()
    },
    get position() {
      return only() ? 'top-left' : 'bottom-right'
    },
  })
  const { container, cleanup } = mountReactive(h(Flow, { instance: flowOf() }, controls))
  const names = () => [...container.querySelectorAll('.pyreon-flow-controls button')].map((button) => button.getAttribute('aria-label'))
  const box = container.querySelector('.pyreon-flow-controls')
  const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!
  zoomIn.focus()
  expect(names()).toEqual(['Zoom in', 'Zoom out', 'Fit view'])
  only.set(true)
  expect(names()).toEqual(['Zoom in', 'Fit view', 'Lock the canvas'])
  expect(container.querySelector('.pyreon-flow-controls')).toBe(box)
  expect(container.querySelector('button[aria-label="Zoom in"]')).toBe(zoomIn)
  expect(document.activeElement).toBe(zoomIn)
  cleanup()
})

it('a lock that was hidden and is back still says that the canvas is locked', () => {
  const shown = signal(true)
  const flow = flowOf()
  const controls = h(Controls, {
    get showLock() {
      return shown()
    },
  })
  const { container, cleanup } = mountReactive(h(Flow, { instance: flow }, controls))
  const lock = () => container.querySelector<HTMLButtonElement>('button[aria-label="Lock the canvas"]')
  lock()!.click()
  shown.set(false)
  expect(lock()).toBeNull()
  shown.set(true)
  expect(lock()!.getAttribute('aria-pressed')).toBe('true')
  expect(flow.config.pannable).toBe(false)
  lock()!.click()
  expect(flow.config.pannable).toBe(true)
  cleanup()
})
