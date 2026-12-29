/** @jsxImportSource @pyreon/core */
/**
 * A layer without a width of its own is measured as it will stand, and has its place before the browser paints it.
 * Real layout: happy-dom has none.
 */
import { _rp, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Overlay } from '../Overlay'
import type { Props } from '../Overlay/component'

type Options = Pick<Props, 'align' | 'alignX' | 'alignY'> & { type: 'dropdown' | 'tooltip' | 'popover' | 'modal' }

let unmount = (): void => {}
beforeEach(() => page.viewport(1000, 700))
afterEach(() => unmount())

const layer = (): HTMLElement => query<HTMLElement>(document, '#layer')

/** A trigger from 400 to 520 and from 300 to 330, and a layer that has no style at all. */
function show({ type, ...options }: Options, trigger = 'left: 400px; width: 120px'): HTMLElement {
  ;({ unmount } = mountInBrowser(
    <Overlay
      type={type}
      {...options}
      trigger={(t) => (
        <button ref={t.ref} id="trigger" style={`position: fixed; padding: 0; border: 0; top: 300px; height: 30px; ${trigger}`} />
      )}
    >
      {(c) => (
        <div ref={c.ref} id="layer">
          This layer has as much room as its own text needs
        </div>
      )}
    </Overlay>,
  ))

  return query<HTMLElement>(document, '#trigger')
}

/** Opens the layer and measures it in the same task, so before the next frame. */
async function open(options: Options): Promise<DOMRect> {
  const trigger = show(options)
  let framed = false
  requestAnimationFrame(() => (framed = true))
  trigger.click()
  await Promise.resolve()
  const box = layer().getBoundingClientRect()
  expect(framed).toBe(false)

  return box
}

const middle = (from: number, to: number): number => (from + to) / 2

describe.each(['dropdown', 'tooltip', 'popover'] as const)('a %s without a width', (type) => {
  it.each(['bottom', 'top'] as const)('stands at the %s of its trigger', async (align) => {
    const at = async (alignX: 'left' | 'center' | 'right'): Promise<DOMRect> => {
      unmount()
      const box = await open({ type, align, alignX })
      if (align === 'bottom') expect(box.top).toBeCloseTo(330, 0)
      else expect(box.bottom).toBeCloseTo(300, 0)

      return box
    }
    expect((await at('left')).left).toBeCloseTo(400, 0)
    const center = await at('center')
    expect(middle(center.left, center.right)).toBeCloseTo(460, 0)
    expect((await at('right')).right).toBeCloseTo(520, 0)
  })

  it.each(['right', 'left'] as const)('stands at the %s of its trigger', async (align) => {
    const at = async (alignY: 'top' | 'center' | 'bottom'): Promise<DOMRect> => {
      unmount()
      const box = await open({ type, align, alignY })
      if (align === 'right') expect(box.left).toBeCloseTo(520, 0)
      else expect(box.right).toBeCloseTo(400, 0)

      return box
    }
    expect((await at('top')).top).toBeCloseTo(300, 0)
    const center = await at('center')
    expect(middle(center.top, center.bottom)).toBeCloseTo(315, 0)
    expect((await at('bottom')).bottom).toBeCloseTo(330, 0)
  })
})

describe('a modal without a width', () => {
  it('stands in the corners of the window', async () => {
    const first = await open({ type: 'modal', alignX: 'left', alignY: 'top' })
    expect(first.left).toBeCloseTo(0, 0)
    expect(first.top).toBeCloseTo(0, 0)

    unmount()
    const last = await open({ type: 'modal', alignX: 'right', alignY: 'bottom' })
    expect(last.right).toBeCloseTo(1000, 0)
    expect(last.bottom).toBeCloseTo(700, 0)
  })

  it('stands in the middle of the window', async () => {
    const box = await open({ type: 'modal', alignX: 'center', alignY: 'center' })
    expect(box.width).toBeLessThan(600)
    expect(middle(box.left, box.right)).toBeCloseTo(500, 0)
    expect(middle(box.top, box.bottom)).toBeCloseTo(350, 0)
  })
})

describe('a layer that is placed again', () => {
  it('is not squeezed by the place it had in a wider window', async () => {
    show({ type: 'popover', alignX: 'left' }, 'left: 500px; width: 100px').click()
    await Promise.resolve()
    const { width } = layer().getBoundingClientRect()
    expect(width).toBeGreaterThan(200)

    await page.viewport(700, 700)
    // No room at the right any more: it ends with the trigger, as wide as before.
    await expect.poll(() => Math.round(layer().getBoundingClientRect().right)).toBe(600)
    expect(layer().getBoundingClientRect().width).toBeCloseTo(width, 0)
  })

  it('is measured with the position it changes to', async () => {
    const position = signal<'static' | 'fixed'>('static')
    ;({ unmount } = mountInBrowser(
      <Overlay
        type="dropdown"
        // What the compiler makes of `position={position()}`.
        position={_rp(position) as unknown as 'static'}
        alignX="center"
        trigger={(t) => <button ref={t.ref} id="trigger" style="position: fixed; padding: 0; left: 400px; width: 120px; top: 300px" />}
      >
        {(c) => (
          <div ref={c.ref} id="layer">
            Text
          </div>
        )}
      </Overlay>,
    ))
    query<HTMLElement>(document, '#trigger').click()
    await Promise.resolve()
    const element = layer()
    expect(element.getBoundingClientRect().width).toBeGreaterThan(900)

    position.set('fixed')
    await Promise.resolve()
    expect(layer()).toBe(element)
    const box = element.getBoundingClientRect()
    expect(middle(box.left, box.right)).toBeCloseTo(460, 0)
  })
})

it('a layer with a transition does not slide to its place', async () => {
  const slow = document.createElement('style')
  slow.textContent = '#layer { transition: all 1s }'
  document.head.append(slow)
  try {
    const trigger = show({ type: 'popover' })
    trigger.click()
    await Promise.resolve()
    expect(layer().getBoundingClientRect().left).toBeCloseTo(400, 0)
    expect(layer().getAnimations()).toEqual([])

    trigger.style.left = '300px'
    window.dispatchEvent(new Event('resize'))
    await expect.poll(() => Math.round(layer().getBoundingClientRect().left)).toBe(300)
    expect(layer().getAnimations()).toEqual([])
  } finally {
    slow.remove()
  }
})

it('a layer that takes the focus as it opens does not scroll the page', async () => {
  const Field = () => {
    let input: HTMLInputElement | null = null
    onMount(() => input?.focus())

    return <input ref={(element: HTMLInputElement | null) => (input = element)} />
  }
  ;({ unmount } = mountInBrowser(
    <div style="height: 3000px">
      <Overlay type="popover" trigger={(t) => <button ref={t.ref} id="trigger" />}>
        {(c) => (
          <div ref={c.ref} id="layer">
            <Field />
          </div>
        )}
      </Overlay>
    </div>,
  ))
  query<HTMLElement>(document, '#trigger').click()
  await Promise.resolve()
  expect(document.activeElement?.tagName).toBe('INPUT')
  expect(window.scrollY).toBe(0)
})
