/**
 * #4937: the palette's own words follow a locale switch. Every text field of `messages` takes a `Text` (a string or an
 * accessor) and is resolved when it is rendered or announced, like `label` and `placeholder` already were, so a
 * signal-backed locale updates an open palette in place (no remount, the query and page kept) and a closed one.
 *
 * The DOM half mounts `<CommandPalette>` and its parts through the real `h()` and `mount()` (the path the published
 * `lib/` takes: it is built with the JSX runtime, not the template compiler). It passes some fields as GETTERS: `h()`
 * renders a function-valued attribute or child reactively, so an accessor alone rendered right even before the fix,
 * while a getter was read once by the old `{ ...DEFAULT_MESSAGES, ...messages }` copy. A custom layout in an app is
 * compiled by the template compiler instead, so the last block compiles one through the real `transformJSX`.
 */
import { transformJSX } from '@pyreon/compiler'
import { h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _resetHotkeys } from '@pyreon/hotkeys/internal'
import { createI18n } from '@pyreon/i18n'
import * as reactivity from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import * as runtimeDom from '@pyreon/runtime-dom'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCommands } from '../commands'
import { CommandEmpty, CommandInput, CommandList, CommandLoading, CommandPalette, usePalette } from '../components'
import { createPalette } from '../palette'
import type { Palette, PaletteMessagesInput, PaletteOptions } from '../palette-types'
import type { Command, Commands } from '../types'

const words = {
  en: { label: 'Commands', placeholder: 'Search', noResults: 'No results', loading: 'Loading…', recent: 'Recent', back: 'Back', close: 'Close', results: 'results' },
  cs: { label: 'Příkazy', placeholder: 'Hledat', noResults: 'Nic nenalezeno', loading: 'Načítání…', recent: 'Naposledy', back: 'Zpět', close: 'Zavřít', results: 'výsledky' },
}

type Lang = keyof typeof words

const cmd = (id: string, extra?: Partial<Command>): Command => ({ id, title: id, ...extra })
const runnable = (id: string, title: string): Command => cmd(id, { title, run: () => {} })
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

let registry: Commands
const cleanups: (() => void)[] = []

beforeEach(() => {
  registry = createCommands()
  _resetHotkeys()
})

afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c()
  registry.dispose()
  _resetHotkeys()
  for (const d of document.querySelectorAll('dialog')) d.remove()
  document.documentElement.removeAttribute('style')
})

/** Every text field as an accessor over `lang`, the functions reading it too. */
function localized(lang: () => Lang): Partial<PaletteMessagesInput> {
  return {
    label: () => words[lang()].label,
    placeholder: () => words[lang()].placeholder,
    noResults: () => words[lang()].noResults,
    loading: () => words[lang()].loading,
    recent: () => words[lang()].recent,
    back: () => words[lang()].back,
    close: () => words[lang()].close,
    results: (n) => `${n} ${words[lang()].results}`,
  }
}

/** The same words, half as getters (read once by a copy) and half as accessors (called at each read). */
function mixed(lang: () => Lang): Partial<PaletteMessagesInput> {
  return {
    label: () => words[lang()].label,
    placeholder: () => words[lang()].placeholder,
    get noResults() {
      return words[lang()].noResults
    },
    loading: () => words[lang()].loading,
    get recent() {
      return words[lang()].recent
    },
    get back() {
      return words[lang()].back
    },
    get close() {
      return words[lang()].close
    },
    results: (n) => `${n} ${words[lang()].results}`,
  }
}

function make(options: PaletteOptions = {}): Palette {
  const p = createPalette({ commands: registry, hotkey: false, debounceMs: 0, ...options })
  cleanups.push(() => p.dispose())

  return p
}

function render(node: VNodeChild): HTMLElement {
  const root = document.createElement('div')
  document.body.append(root)
  const unmount = mount(node as never, root)
  cleanups.push(() => {
    unmount()
    root.remove()
  })

  return root
}

describe('createPalette: messages follow a signal-backed locale', () => {
  it('every text field resolves when read, for the open and the closed palette', () => {
    const lang = signal<Lang>('en')
    const p = make({ messages: localized(lang) })

    expect([p.messages.noResults, p.messages.loading, p.messages.recent, p.messages.back, p.messages.close]).toEqual(['No results', 'Loading…', 'Recent', 'Back', 'Close'])
    expect([p.label(), p.placeholder()]).toEqual(['Commands', 'Search'])
    lang.set('cs')
    expect([p.messages.noResults, p.messages.loading, p.messages.recent, p.messages.back, p.messages.close]).toEqual(['Nic nenalezeno', 'Načítání…', 'Naposledy', 'Zpět', 'Zavřít'])
    expect([p.label(), p.placeholder(), p.messages.label, p.messages.placeholder]).toEqual(['Příkazy', 'Hledat', 'Příkazy', 'Hledat'])
  })

  it('the issue repro: @pyreon/i18n t() in messages, and a getter, are read at each use', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: { none: 'No results', back: 'Back' }, cs: { none: 'Nic nenalezeno', back: 'Zpět' } } })
    const p = make({
      messages: {
        noResults: () => i18n.t('none'),
        get back() {
          return i18n.t('back')
        },
      },
    })
    i18n.locale.set('cs')
    expect(p.messages.noResults).toBe('Nic nenalezeno')
    expect(p.messages.back).toBe('Zpět')
  })

  it('the live region and the Recent heading switch in an open palette, which keeps its query', async () => {
    registry.register([runnable('save', 'Save'), runnable('open', 'Open')])
    await registry.run('save')
    const lang = signal<Lang>('en')
    const p = make({ messages: localized(lang) })
    p.open()
    expect(p.groups()[0]?.title).toBe('Recent')
    lang.set('cs')
    expect(p.groups()[0]?.title).toBe('Naposledy')

    p.setQuery('zzz')
    await tick()
    expect(p.announcement()).toBe('Nic nenalezeno')
    lang.set('en')
    expect(p.announcement()).toBe('No results')
    p.setQuery('s')
    await tick()
    expect(p.announcement()).toBe(`${p.results().length} results`)
    lang.set('cs')
    expect(p.announcement()).toBe(`${p.results().length} výsledky`)
    expect(p.isOpen()).toBe(true)
    expect(p.query()).toBe('s')
  })

  // A compatibility check, not a regression test: it passes before the fix too, and guards the fix against breaking strings.
  it('plain strings work as before, and a field left out stays English', () => {
    const p = make({ messages: { noResults: 'Nic', back: 'Zpět' } })
    expect([p.messages.noResults, p.messages.back, p.messages.close, p.messages.results(2)]).toEqual(['Nic', 'Zpět', 'Close', '2 results'])
  })
})

describe('<CommandPalette>: the rendered words follow the locale without a remount', () => {
  it('back and close names, the empty state and the live region update in place', async () => {
    registry.register([cmd('theme', { title: 'Theme', children: [runnable('dark', 'Dark')] })])
    const lang = signal<Lang>('en')
    const p = make({ messages: mixed(lang) })
    render(<CommandPalette palette={p} />)
    p.open('theme')
    await tick()
    p.setQuery('zzz')
    await tick()

    const back = document.querySelector('.pcmd-back') as HTMLButtonElement
    const close = document.querySelector('.pcmd-close') as HTMLButtonElement
    const empty = document.querySelector('.pcmd-empty') as HTMLElement
    const live = document.querySelector('dialog output') as HTMLOutputElement
    const dialog = document.querySelector('dialog') as HTMLDialogElement
    expect([back.getAttribute('aria-label'), close.getAttribute('aria-label'), empty.textContent, live.textContent]).toEqual(['Back', 'Close', 'No results', 'No results'])
    expect(dialog.getAttribute('aria-label')).toBe('Commands')

    lang.set('cs')
    await tick()
    expect([back.getAttribute('aria-label'), close.getAttribute('aria-label'), empty.textContent, live.textContent]).toEqual(['Zpět', 'Zavřít', 'Nic nenalezeno', 'Nic nenalezeno'])
    expect(dialog.getAttribute('aria-label')).toBe('Příkazy')
    // The same elements, the same page and query: nothing was remounted.
    expect(document.querySelector('.pcmd-back')).toBe(back)
    expect(document.querySelector('.pcmd-empty')).toBe(empty)
    expect([p.page(), p.query()]).toEqual([['theme'], 'zzz'])
  })

  it('a switch while closed shows the new words at the next open', async () => {
    const lang = signal<Lang>('en')
    const p = make({ messages: mixed(lang) })
    render(<CommandPalette palette={p} />)
    lang.set('cs')
    p.open()
    await tick()
    expect(document.querySelector('.pcmd-close')?.getAttribute('aria-label')).toBe('Zavřít')
    p.close()
    await tick()
    lang.set('en')
    p.open()
    await tick()
    expect(document.querySelector('.pcmd-close')?.getAttribute('aria-label')).toBe('Close')
  })

  it('the headless parts: <CommandLoading> and the Recent heading follow the locale', async () => {
    let answer: (rows: Command[]) => void = () => {}
    registry.register([
      runnable('recent-one', 'Recent one'),
      cmd('search', { title: 'Search', children: () => new Promise<Command[]>((resolve) => (answer = resolve)) }),
    ])
    await registry.run('recent-one')
    const lang = signal<Lang>('en')
    const p = make({ messages: mixed(lang) })
    render(
      <CommandPalette palette={p}>
        <CommandInput />
        <CommandList />
        <CommandEmpty />
        <CommandLoading />
      </CommandPalette>,
    )
    p.open()
    await tick()
    const heading = (): string | null | undefined => document.querySelector('.pcmd-heading')?.textContent
    expect(heading()).toBe('Recent')
    lang.set('cs')
    await tick()
    expect(heading()).toBe('Naposledy')

    p.open('search')
    await tick()
    const loading = document.querySelector('.pcmd-loading') as HTMLElement
    expect(loading.textContent).toBe('Načítání…')
    lang.set('en')
    await tick()
    expect(loading.textContent).toBe('Loading…')
    expect(document.querySelector('.pcmd-loading')).toBe(loading)
    answer([])
    await tick()
  })
})

/** Compile `source` (defining `Layout`) with the real compiler for the client, and return `Layout`. */
function compileLayout(source: string): ComponentFn {
  const { code } = transformJSX(source, 'layout.tsx', { ssr: false })
  const body = code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, '')
  const scope: Record<string, unknown> = { ...runtimeDom, ...reactivity, h, usePalette }
  const names = Object.keys(scope).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k))

  return new Function(...names, `${body}\nreturn Layout`)(...names.map((k) => scope[k])) as ComponentFn
}

describe('a custom layout compiled by the real compiler', () => {
  // `back` and `noResults` are getters here: the runtime renders a function-valued attribute or text reactively on this path
  // too, so with accessors alone this passed before the fix.
  it('reads palette.messages in accessors, as documented: the attribute and the text follow the locale in place', async () => {
    const Layout = compileLayout(`import { usePalette } from '@pyreon/command/components'
export function Layout() {
  const palette = usePalette()
  return (
    <div class="lay">
      <button type="button" class="my-back" aria-label={() => palette.messages.back}>←</button>
      <p class="my-empty">{() => palette.messages.noResults}</p>
    </div>
  )
}`)
    const lang = signal<Lang>('en')
    const p = make({ messages: mixed(lang) })
    render(h(CommandPalette, { palette: p }, h(Layout, null)))
    p.open()
    await tick()
    const back = document.querySelector('.my-back') as HTMLButtonElement
    const empty = document.querySelector('.my-empty') as HTMLElement
    expect([back.getAttribute('aria-label'), empty.textContent]).toEqual(['Back', 'No results'])
    lang.set('cs')
    await tick()
    expect([back.getAttribute('aria-label'), empty.textContent]).toEqual(['Zpět', 'Nic nenalezeno'])
    expect(document.querySelector('.my-back')).toBe(back)
  })
})
