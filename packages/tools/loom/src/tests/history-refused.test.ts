// @vitest-environment happy-dom
/** Selecting a package writes the hash and brings its row on screen, also when the browser refuses the write. */
import { rmSync } from 'node:fs'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { buildReport } from '../core'
import { hashForSel } from '../ui/prefs'
import { Observatory } from '../ui/Observatory'
import { makeFixtureWorkspace } from './fixture'

const { replaceState } = history

afterEach(() => {
  history.replaceState = replaceState
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

it('the row of the selected package comes on screen when the browser refuses the hash, and the next one writes it', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = makeFixtureWorkspace()
  const el = document.body.appendChild(document.createElement('div'))
  const unmount = mount(h(Observatory, { report: buildReport(root) }), el)
  try {
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-testid="pkg-${id}"]`)!
    history.replaceState = () => {
      throw new DOMException('Attempt to use history.replaceState() more than 100 times per 10 seconds', 'SecurityError')
    }
    // The page brings the package of its address on screen first.
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const shown = vi.fn()
    row('@fix/util').scrollIntoView = shown
    row('@fix/util').click()
    expect(location.hash).toBe('')
    expect(error).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(shown).toHaveBeenCalledTimes(1))
    history.replaceState = replaceState
    row('@fix/app').click()
    expect(location.hash).toBe(hashForSel('@fix/app'))
  } finally {
    unmount()
    el.remove()
    rmSync(root, { recursive: true, force: true })
  }
})
