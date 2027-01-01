/** @jsxImportSource @pyreon/core */
import {
  type ColorModeInput,
  type ComponentFn,
  h,
  lazy,
  onMount,
  Suspense,
  systemColorMode,
  useColorMode,
  useContext,
  type VNodeChild,
} from '@pyreon/core'
import { computed, effect, signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import '@pyreon/unistyle'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { init } from '../config'
import { context } from '../context'
import { PyreonUI } from '../PyreonUI'

// A page that a server rendered light, on a system set to dark, in real
// Chromium: what hydrates starts with the server's mode and has the browser's
// before anything is painted. The server HTML below is what `renderToString`
// emits for the same trees.

const theme = { rootSize: 16, breakpoints: { xs: 0 } }
const root = document.documentElement

let systemIs: 'light' | 'dark' = 'dark'
const listeners: Array<(e: { matches: boolean }) => void> = []

const setSystem = (mode: 'light' | 'dark'): void => {
  systemIs = mode
  for (const tell of listeners) tell({ matches: mode === 'dark' })
}

const mismatches: unknown[] = []
let stopListening: () => void
const hosts: Array<() => void> = []

function page(html: string, view: ComponentFn): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  const dispose = hydrateRoot(host, h(view, null))
  hosts.push(() => {
    dispose()
    host.remove()
  })

  return host
}

/** What `look` sees in each frame the browser paints until `stop`, read right before the paint. */
function frames(look: () => string): { seen: string[]; stop: () => Promise<string[]> } {
  const seen: string[] = []
  let on = true
  const next = (): void => {
    if (!on) return
    seen.push(look())
    requestAnimationFrame(next)
  }
  requestAnimationFrame(next)
  // Also after a test that fails.
  hosts.push(() => void (on = false))

  return {
    seen,
    stop: async () => {
      const enough = seen.length + 3
      await vi.waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(enough))
      on = false

      return seen
    },
  }
}

beforeAll(() => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    () =>
      ({
        get matches() {
          return systemIs === 'dark'
        },
        addEventListener: (_: string, tell: (e: { matches: boolean }) => void) => listeners.push(tell),
      }) as unknown as MediaQueryList,
  )
  stopListening = onHydrationMismatch((m) => void mismatches.push(m))
  const style = document.createElement('style')
  style.textContent = '.light { color: rgb(1, 1, 1) } .dark { color: rgb(250, 250, 250) }'
  document.head.append(style)
})

afterEach(() => {
  for (const end of hosts.splice(0)) end()
  mismatches.length = 0
  setSystem('dark')
  root.removeAttribute('data-theme')
  root.removeAttribute('data-page')
  root.style.colorScheme = ''
})

afterAll(() => {
  stopListening()
  vi.restoreAllMocks()
})

/** The mode in a text, in a class, and in what is there at all. */
const Badge: ComponentFn = () => {
  const mode = useColorMode()

  return h(
    'section',
    null,
    h('b', { class: () => mode() }, () => mode()),
    () => (mode() === 'dark' ? h('i', null, 'night') : h('u', null, 'day')),
    h('input', { name: 'q' }),
  )
}

const BADGE = '<section><b class="light">light</b><!--$--><u>day</u><!--/$--><input name="q" /></section>'

describe('a page from the server on a dark system', () => {
  it('hydrates in the server mode, and no frame shows it after that', async () => {
    const host = document.createElement('div')
    host.innerHTML = BADGE
    document.body.append(host)
    const text = host.querySelector('b')!
    const input = host.querySelector('input')!
    input.focus()
    document.execCommand('insertText', false, 'typed')
    const painted = frames(() => `${text.textContent} ${getComputedStyle(text).color} ${host.querySelector('i,u')!.textContent}`)
    await vi.waitFor(() => expect(painted.seen.length).toBeGreaterThan(1))
    const before = painted.seen.length

    const dispose = hydrateRoot(host, h(Badge, null))
    hosts.push(() => {
      dispose()
      host.remove()
    })
    expect(text.textContent).toBe('light')
    expect(mismatches).toEqual([])

    const seen = await painted.stop()
    expect(new Set(seen.slice(0, before))).toEqual(new Set(['light rgb(1, 1, 1) day']))
    expect(new Set(seen.slice(before))).toEqual(new Set(['dark rgb(250, 250, 250) night']))
    // The nodes of the server, with what the visitor did in them.
    expect(host.querySelector('b')).toBe(text)
    expect(host.querySelector('input')).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('typed')
  })

  it('below PyreonUI mode="system", for useColorMode and the context of the UI system', async () => {
    const Both: ComponentFn = () => {
      const mode = useColorMode()
      const ui = useContext(context)

      return h('p', { class: () => ui().mode, title: () => String(ui().isDark) }, () => mode())
    }
    const host = page('<p class="light" title="false">light</p>', () =>
      h(PyreonUI, { theme, mode: 'system' }, h(Both, null)),
    )
    const p = host.querySelector('p')!
    expect(p.outerHTML).toBe('<p class="light" title="false">light</p>')
    await Promise.resolve()
    expect(p.outerHTML).toBe('<p class="dark" title="true">dark</p>')
    expect(host.querySelector('p')).toBe(p)
    expect(mismatches).toEqual([])
  })

  it('a section that flips the mode hydrates flipped', async () => {
    const Text: ComponentFn = () => h('p', null, useColorMode())
    const host = page('<p>dark</p>', () => h(PyreonUI, { theme, mode: 'system', inversed: true }, h(Text, null)))
    expect(host.textContent).toBe('dark')
    await Promise.resolve()
    expect(host.textContent).toBe('light')
    expect(mismatches).toEqual([])
  })

  it('a part whose code arrives later starts in the server mode too', async () => {
    let land!: () => void
    const Later = lazy(() => new Promise<{ default: ComponentFn }>((done) => (land = () => done({ default: Badge }))))
    const Text: ComponentFn = () => h('em', null, useColorMode())
    const host = page(`<main><em>light</em><!--$--><!--$-->${BADGE}<!--/$--><!--/$--></main>`, () =>
      h(PyreonUI, { theme, mode: 'system' }, h('main', null, h(Text, null), h(Suspense, { fallback: 'wait' }, h(Later, null)))),
    )
    await Promise.resolve()
    expect(host.querySelector('em')!.textContent).toBe('dark')
    const text = host.querySelector('b')!
    expect(text.textContent).toBe('light')

    const changes: string[] = []
    const watching = new MutationObserver(() => changes.push(text.className))
    watching.observe(text, { attributes: true, characterData: true, childList: true, subtree: true })
    land()
    await vi.waitFor(() => expect(text.textContent).toBe('dark'))
    expect(host.querySelector('b')).toBe(text)
    expect(host.querySelector('section')!.textContent).toBe('darknight')
    expect(mismatches).toEqual([])
    expect(changes).toEqual(['dark'])
    watching.disconnect()
  })

  it('a read in setup or in onMount has the mode of the browser, so it is not light for ever', async () => {
    const seen: string[] = []
    const drawn: string[] = []
    const Once: ComponentFn = () => {
      const mode = useColorMode()
      const ui = useContext(context)
      const look = (): void => void seen.push(mode(), ui().mode)
      look()
      onMount(() => {
        look()
        // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- the test is about an effect that is made here
        effect(() => void drawn.push(mode()))
      })

      return h('p', null, mode)
    }
    const host = page('<p>light</p>', () => h(PyreonUI, { theme, mode: 'system' }, h(Once, null)))
    expect(host.textContent).toBe('light')
    expect(seen).toEqual(['dark', 'dark', 'dark', 'dark'])
    await Promise.resolve()
    expect(host.textContent).toBe('dark')
    expect(drawn).toEqual(['dark'])
  })
})

describe('the mode on the html element', () => {
  afterEach(() => init({ cssVariables: false }))

  /** Hydrates a light page below `<PyreonUI mode>`, with what is written to `data-theme` on the way. */
  const hydrated = (view: (text: VNodeChild) => VNodeChild) => {
    init({ cssVariables: true })
    const set = vi.spyOn(root, 'setAttribute')
    const Text: ComponentFn = () => h('p', null, useColorMode())
    const host = page('<p>light</p>', () => view(h(Text, null)))

    return {
      host,
      written: () => set.mock.calls.filter(([name]) => name === 'data-theme').map(([, value]) => value),
      end: () => set.mockRestore(),
    }
  }

  it('waits for a mode that the app computes, and the components hydrate as served', async () => {
    const { host, written, end } = hydrated((text) => {
      const system = systemColorMode()

      return h(PyreonUI, { theme, mode: computed(() => system()) }, text)
    })
    expect(host.textContent).toBe('light')
    expect(mismatches).toEqual([])
    await Promise.resolve()
    expect(host.textContent).toBe('dark')
    expect(written()).toEqual(['dark'])
    end()
  })

  it.each(['light', 'dark'] as const)('is only the saved choice when that is set in onMount (%s)', async (saved) => {
    setSystem(saved === 'dark' ? 'light' : 'dark')
    const { host, written, end } = hydrated((text) => {
      const mode = signal<ColorModeInput>('system')
      onMount(() => mode.set(saved))

      return h(PyreonUI, { theme, mode }, text)
    })
    expect(mismatches).toEqual([])
    await Promise.resolve()
    expect(host.textContent).toBe(saved)
    expect(written()).toEqual([saved])
    end()
  })

  it('an effect of the app that writes the mode there ends with the one of the browser', async () => {
    const Page: ComponentFn = () => {
      const mode = useColorMode()
      mode()
      root.setAttribute('data-page', 'start')
      effect(() => void (root.style.colorScheme = mode()))

      return h('p', null, mode)
    }
    const host = page('<p>light</p>', Page)
    expect(host.textContent).toBe('light')
    await new Promise((done) => requestAnimationFrame(done))
    expect(host.textContent).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
  })

  it('is never the one of the server, and no frame shows its colours', async () => {
    init({ cssVariables: true })
    const style = document.createElement('style')
    style.textContent = 'body { color: rgb(1, 1, 1) } [data-theme="dark"] body { color: rgb(250, 250, 250) }'
    document.head.append(style)
    // What the script in the head leaves before the first paint.
    root.setAttribute('data-theme', 'dark')
    const written: Array<string | null> = []
    const watching = new MutationObserver((all) => all.forEach(() => written.push(root.getAttribute('data-theme'))))
    watching.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    const set = vi.spyOn(root, 'setAttribute')
    const painted = frames(() => getComputedStyle(document.body).color)

    const Text: ComponentFn = () => h('p', null, useColorMode())
    const host = page('<p>light</p>', () => h(PyreonUI, { theme, mode: 'system' }, h(Text, null)))
    expect(host.textContent).toBe('light')
    const seen = await painted.stop()
    expect(host.textContent).toBe('dark')
    expect(new Set(seen)).toEqual(new Set(['rgb(250, 250, 250)']))
    expect(set.mock.calls.filter(([name]) => name === 'data-theme').map(([, value]) => value)).not.toContain('light')
    expect(written).not.toContain('light')
    setSystem('light')
    expect(root.getAttribute('data-theme')).toBe('light')
    watching.disconnect()
    set.mockRestore()
    style.remove()
  })
})

describe('a page from the server on a light system', () => {
  it('runs no reader twice', async () => {
    setSystem('light')
    const runs: Record<string, number> = {}
    const count = <T,>(name: string, value: T): T => {
      runs[name] = (runs[name] ?? 0) + 1

      return value
    }
    const All: ComponentFn = (): VNodeChild => {
      const mode = useColorMode()
      const ui = useContext(context)
      effect(() => void count('effect', mode()))

      return h('p', { class: () => count('class', ui().mode) }, () => count('text', mode()))
    }
    const host = page('<p class="light">light</p>', () => h(PyreonUI, { theme, mode: 'system' }, h(All, null)))
    await new Promise((done) => requestAnimationFrame(done))
    expect(host.innerHTML).toBe('<p class="light">light</p>')
    expect(runs).toEqual({ effect: 1, class: 1, text: 1 })
  })
})
