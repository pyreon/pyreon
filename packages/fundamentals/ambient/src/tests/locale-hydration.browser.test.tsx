// Real Chromium, real server HTML: the client hydrates what `renderToString` produced under a provided locale. It must
// provide the same locale; nothing else in the page tells it (an unprovided root uses `navigator.language`). The HTML
// comes from bun through the `renderLocaleLabel` command (see `fixtures/locale-server.ts`).
import { h } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { commands } from 'vitest/browser'
import { resetLocaleState } from '../locale'
import { Label, Root } from './fixtures/locale-app'

declare module 'vitest/browser' {
  interface BrowserCommands {
    renderLocaleLabel: (tag: string) => Promise<string>
  }
}

// A locale Chromium's navigator never reports here (the runner is en-US), so a fall-through to navigator is visible.
const SERVER_LOCALE = 'de-AT'

function hydrate(markup: string, tag?: string): { text: string; adopted: boolean; mismatches: string[]; done: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  el.innerHTML = markup
  const serverNode = el.querySelector('p')
  const mismatches: string[] = []
  const off = onHydrationMismatch((info) => mismatches.push(JSON.stringify(info)))
  const cleanup = hydrateRoot(el, (tag === undefined ? h(Label, null) : h(Root, { tag }, h(Label, null))) as never)
  off()

  return {
    text: el.querySelector('p')?.textContent ?? '',
    adopted: serverNode !== null && el.querySelector('p') === serverNode,
    mismatches,
    done: () => {
      cleanup()
      el.remove()
    },
  }
}

afterEach(() => resetLocaleState())

describe('a locale provided on both sides hydrates cleanly', () => {
  it('no mismatch, the server text and node kept, also for a tag core has to normalise', async () => {
    for (const tag of [SERVER_LOCALE, 'de_AT', 'not a tag']) {
      const result = hydrate(await commands.renderLocaleLabel(tag), tag)

      expect(result.mismatches, `hydration mismatches for ${tag}`).toEqual([])
      expect(result.text).toContain(tag === 'not a tag' ? 'December' : 'Dezember')
      expect(result.adopted, 'the server node is adopted, not rebuilt').toBe(true)
      result.done()
    }
  })

  it('control: provided on the server only, the client text is not the server text', async () => {
    expect(navigator.language.toLowerCase().startsWith('de')).toBe(false)
    const result = hydrate(await commands.renderLocaleLabel(SERVER_LOCALE))

    expect(result.mismatches.length > 0 || !result.text.includes('Dezember')).toBe(true)
    result.done()
  })
})
