/**
 * `useStorage` / `useSessionStorage` on a page the server rendered with the
 * default, opened by a visitor who has a stored value. Real Chromium, real
 * `localStorage`. Here and not in `@pyreon/storage`, which has no renderer.
 *
 * Taking the page over shows the stored value at once, and nothing is reported.
 * Neither the page nor the app ever reads the default: an effect that saves what
 * it reads would write it over the stored value, and content that only a visitor
 * without a stored value gets would be set up for everybody.
 */
import { h, onMount, Show, type VNodeChild } from '@pyreon/core'
import { computed, effect } from '@pyreon/reactivity'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { type StorageSignal, useSessionStorage, useStorage } from '@pyreon/storage'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let host: HTMLDivElement
let mismatches: unknown[]
let stopListening: () => void
const cleanups: (() => void)[] = []

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  mismatches = []
  stopListening = onHydrationMismatch((mismatch) => mismatches.push(mismatch))
})

afterEach(() => {
  for (const end of cleanups.splice(0)) end()
  stopListening()
  host.remove()
  localStorage.clear()
  sessionStorage.clear()
})

function hydrate(html: string, page: () => VNodeChild): void {
  host.innerHTML = html
  cleanups.push(hydrateRoot(host, h(page, null)))
}

const shown = (): string => host.innerHTML.replace(/<!--[^>]*-->/g, '')

/** A text, a class and a part of the page that follow one stored value. */
const view = (theme: StorageSignal<string>): VNodeChild =>
  h(
    'main',
    { class: () => theme() },
    h('p', null, () => theme()),
    h(Show, { when: () => theme() === 'dark', fallback: h('i', null, 'day') }, h('b', null, 'night')),
  )

const SENT = '<main class="light"><p>light</p><!--$--><i>day</i><!--/$--></main>'
const DARK = '<main class="dark"><p>dark</p><b>night</b></main>'

describe.each([
  ['useStorage', useStorage, () => localStorage],
  ['useSessionStorage', useSessionStorage, () => sessionStorage],
] as const)('%s on a page of the server', (_name, useStored, storage) => {
  it('shows the stored value once the page is taken over, in the paragraph the server sent', () => {
    storage().setItem('theme', '"dark"')
    host.innerHTML = SENT
    const paragraph = host.querySelector('p')
    cleanups.push(hydrateRoot(host, h(() => view(useStored('theme', 'light')), null)))

    expect(shown()).toBe(DARK)
    expect(host.querySelector('p')).toBe(paragraph)
    expect(mismatches).toEqual([])
    expect(storage().getItem('theme')).toBe('"dark"')
  })

  it('never sets up what only a visitor without the stored value gets', () => {
    storage().setItem('user', '"ada"')
    const ran: string[] = []
    const Login = () => {
      ran.push('setup')
      onMount(() => void ran.push('mount'))

      return h('i', null, 'log in')
    }
    hydrate('<main><!--$--><i>log in</i><!--/$--></main>', () => {
      const user = useStored('user', '')

      return h('main', null, h(Show, { when: () => user() === '', fallback: h('b', null, 'hello') }, h(Login, null)))
    })

    expect(shown()).toBe('<main><b>hello</b></main>')
    expect(ran).toEqual([])
    expect(mismatches).toEqual([])
  })

  it('has the stored value at the first read of a page mounted in the browser', () => {
    storage().setItem('theme', '"dark"')
    const first: string[] = []
    const Page = () => {
      const theme = useStored('theme', 'light')
      first.push(theme())

      return view(theme)
    }
    cleanups.push(mount(h(Page, null), host))

    expect(first).toEqual(['dark'])
    expect(shown()).toBe(DARK)
  })
})

describe('what the app itself reads while its page is hydrated', () => {
  it('an effect that saves never saves the default over the stored value', () => {
    localStorage.setItem('draft', '"half a letter"')
    const saved: string[] = []
    hydrate('<p></p>', () => {
      const draft = useStorage('draft', '')
      effect(() => {
        saved.push(draft())
        localStorage.setItem('copy', draft())
      })

      return h('p', null, () => draft())
    })

    expect(saved).toEqual(['half a letter'])
    expect(localStorage.getItem('copy')).toBe('half a letter')
    expect(shown()).toBe('<p>half a letter</p>')
  })

  it('a setup, a handler and a mount callback have the stored value, directly and through a computed', () => {
    localStorage.setItem('theme', '"dark"')
    const read: string[] = []
    hydrate('<p>light</p>', () => {
      const theme = useStorage('theme', 'light')
      const loud = computed(() => `${theme()}!`)
      read.push(theme(), loud())
      onMount(() => {
        read.push(theme(), loud(), theme.peek())
      })

      return h('p', null, () => theme())
    })

    expect(read).toEqual(['dark', 'dark!', 'dark', 'dark!', 'dark'])
  })

  it('a write in a setup counts on from the stored value, and stays', () => {
    localStorage.setItem('visits', '7')
    hydrate('<p>0</p>', () => {
      const visits = useStorage('visits', 0)
      visits.update((count) => count + 1)

      return h('p', null, () => visits())
    })

    expect(shown()).toBe('<p>8</p>')
    expect(localStorage.getItem('visits')).toBe('8')
  })
})

describe('more than one reader', () => {
  it('two components with the same key show one value, and go on together', () => {
    localStorage.setItem('theme', '"dark"')
    const signals: StorageSignal<string>[] = []
    const Kid = () => {
      const theme = useStorage('theme', 'light')
      signals.push(theme)

      return h('p', null, () => theme())
    }
    hydrate('<div><p>light</p><p>light</p></div>', () => h('div', null, h(Kid, null), h(Kid, null)))
    expect(shown()).toBe('<div><p>dark</p><p>dark</p></div>')
    signals[0]?.set('blue')

    expect(shown()).toBe('<div><p>blue</p><p>blue</p></div>')
    expect(mismatches).toEqual([])
  })

  it('a signal made outside every component works the same', () => {
    localStorage.setItem('module-theme', '"dark"')
    const theme = useStorage('module-theme', 'light')
    hydrate(SENT, () => view(theme))

    expect(shown()).toBe(DARK)
    expect(mismatches).toEqual([])
  })

  it('what runs already never goes back to the default when an island hydrates later', () => {
    localStorage.setItem('theme', '"dark"')
    const page = document.createElement('div')
    document.body.append(page)
    const saved: string[] = []
    const wrote: string[] = []
    const Page = () => {
      const theme = useStorage('theme', 'light')
      const isOpen = useSessionStorage('open', true)
      effect(() => {
        isOpen()
        saved.push(theme())
      })

      return h('p', null, () => {
        wrote.push(`${isOpen()} ${theme()}`)

        return theme()
      })
    }
    cleanups.push(mount(h(Page, null), page), () => page.remove())
    const Island = () => {
      const theme = useStorage('theme', 'light')
      const isOpen = useSessionStorage('open', true)
      isOpen.set(false)
      onMount(() => {
        isOpen.set(true)
        wrote.push(page.textContent ?? '')
      })

      return h('i', null, () => theme())
    }
    hydrate('<i>light</i>', () => h(Island, null))

    expect(shown()).toBe('<i>dark</i>')
    expect(saved).toEqual(['dark', 'dark', 'dark'])
    expect(wrote).toEqual(['true dark', 'false dark', 'true dark', 'dark'])
    expect(page.textContent).toBe('dark')
    expect(mismatches).toEqual([])
  })
})
