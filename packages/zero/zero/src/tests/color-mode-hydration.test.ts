// @vitest-environment happy-dom
// A page that a server rendered light, on a system set to dark, in a zero app:
// `resolvedColorMode()` starts with the theme of the server and has the visitor's
// right after, whether something on the page calls `initColorMode()` or not.
import { h, useColorMode } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { colorMode, initColorMode, resolvedColorMode, setColorMode } from '../color-mode'
import { _resetInitThemeForTests } from '../internal'

const root = document.documentElement
let tell: ((e: { matches: boolean }) => void) | undefined
const mismatches: unknown[] = []
let stopListening: () => void
let end: (() => void) | undefined

const Text = () => {
  const mode = useColorMode()

  return h('p', null, () => `${resolvedColorMode()} ${mode()}`)
}

function page(view: () => ReturnType<typeof h>, text = 'light light'): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = `<p>${text}</p>`
  document.body.append(host)
  const dispose = hydrateRoot(host, h(view, null))
  end = () => {
    dispose()
    host.remove()
  }

  return host
}

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => void (tell = fn),
  }))
  stopListening = onHydrationMismatch((m) => void mismatches.push(m))
})

beforeEach(() => {
  _resetInitThemeForTests()
  localStorage.clear()
  colorMode.set('system')
})

afterEach(() => {
  end?.()
  end = undefined
  tell?.({ matches: true })
  mismatches.length = 0
  root.style.colorScheme = ''
  delete root.dataset.theme
})

afterAll(() => {
  stopListening()
  vi.unstubAllGlobals()
})

describe('a zero page from the server on a dark system', () => {
  it('hydrates in the theme of the server and follows the system, with nothing that starts it', async () => {
    const host = page(() => h(Text, null))
    expect(host.textContent).toBe('light light')
    expect(mismatches).toEqual([])
    await Promise.resolve()
    expect(host.textContent).toBe('dark dark')
    tell!({ matches: false })
    expect(host.textContent).toBe('light light')
  })

  it('the same with initColorMode() in the layout, and <html> is never light', async () => {
    const host = page(() => {
      initColorMode()

      return h(Text, null)
    })
    expect(host.textContent).toBe('light light')
    expect(root.dataset.theme).toBe('dark')
    await Promise.resolve()
    expect(host.textContent).toBe('dark dark')
    expect(root.dataset.theme).toBe('dark')
    expect(mismatches).toEqual([])
  })

  it('a saved choice that is the theme of the server stays, and nothing is dark in between', async () => {
    localStorage.setItem('zero-theme', 'light')
    const seen = new Set<string>()
    const host = page(() => {
      initColorMode()
      effect(() => void seen.add(resolvedColorMode()))

      return h('p', null, resolvedColorMode)
    }, 'light')
    await new Promise((done) => setTimeout(done))
    expect(host.textContent).toBe('light')
    expect(mismatches).toEqual([])
    expect(root.dataset.theme).toBe('light')
    expect([...seen]).toEqual(['light'])
  })

  it("setColorMode('system') writes the theme of the system to <html>", () => {
    setColorMode('system')
    expect(root.dataset.theme).toBe('dark')
  })
})
