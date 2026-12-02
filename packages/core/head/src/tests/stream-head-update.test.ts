/**
 * #5011 — the head of a STREAMED document (`createStreamHead`). The shell
 * carries what was registered before the first chunk; `update()` carries only
 * the DELTA since the last delivery as an inline script. Locked here:
 *
 * - The server never compares live DOM (a browser hides a CSP nonce on live
 *   elements, so a DOM comparison saw every nonce'd tag as changed and re-ran
 *   inline scripts): it remembers what it delivered, per key, and a tag whose
 *   key did not change is never touched.
 * - No update when nothing changed; the applier function is defined once.
 * - The applier builds elements with DOM APIs (no `innerHTML`), keyed like
 *   `syncDom`, so hydration adopts instead of duplicating.
 * - `<html>` / `<body>` attributes follow #5009's rule: `class` is a token list
 *   where head owns only the tokens it added (`data-pyreon-head-class`).
 * - Payloads cannot break out of the script; event handlers never reach the DOM.
 * - A head that cannot be serialized is reported and left out, never thrown.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HeadEntry, HeadTag } from '../context'
import { createHeadContext, HeadProvider, useHead } from '../index'
import { createStreamHead, type StreamPosition } from '../ssr'

/** Run an update script the way the browser would (inline, no module). */
function runInline(script: string): void {
  expect(script.startsWith('<script')).toBe(true)
  const body = script.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')
  new Function(body)()
}

const meta = (name: string, content: string): HeadTag => ({ tag: 'meta', key: name, props: { name, content } })

/** A stream head with one entry per call to `set`, replacing the previous one. */
function stream(nonce?: string, onError?: (err: unknown) => void) {
  const sh = createStreamHead({ nonce, onError })
  const id = Symbol('page')
  return {
    sh,
    set(entry: HeadEntry) {
      sh.context.add(id, entry)
    },
  }
}

afterEach(() => {
  document.head.innerHTML = ''
  document.title = ''
  for (const el of [document.documentElement, document.body]) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
  }
  document.body.innerHTML = ''
  delete (window as { __PHS?: unknown }).__PHS
})

describe('createStreamHead: shell, then deltas', () => {
  it('the shell carries the head registered so far; no update while nothing changed', () => {
    const { sh, set } = stream()
    expect(sh.update()).toBe('')
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }, meta('description', 'd')] })
    const head = sh.shell()
    expect(head).toContain('<title>T</title>')
    expect(head).toContain('data-pyreon-head="description"')
    expect(sh.update()).toBe('')
    // A registration that resolves to the same head is not an update either.
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }, meta('description', 'd')] })
    expect(sh.update()).toBe('')
  })

  it('an update carries only what changed: added, changed and removed keys, and the title', () => {
    const { sh, set } = stream()
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }, meta('description', 'd'), meta('robots', 'index')] })
    document.head.innerHTML = sh.shell()
    document.title = 'T'
    const robots = document.head.querySelector('meta[name="robots"]')

    set({ tags: [{ tag: 'title', key: 'title', children: 'T2' }, meta('robots', 'index'), meta('og:x', 'o'), meta('description', 'd2')] })
    const script = sh.update()
    expect(script).not.toContain('"robots"')
    runInline(script)
    expect(document.title).toBe('T2')
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('d2')
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.head.querySelector('meta[name="og:x"]')?.getAttribute('data-pyreon-head')).toBe('og:x')
    // Unchanged key: the very same element, never touched.
    expect(document.head.querySelector('meta[name="robots"]')).toBe(robots)

    set({ tags: [{ tag: 'title', key: 'title', children: 'T2' }] })
    runInline(sh.update())
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()
    expect(document.head.querySelector('meta[name="description"]')).toBeNull()
    expect(document.title).toBe('T2')
  })

  it('defines the applier once per document; later updates only call it', () => {
    const { sh, set } = stream()
    sh.shell()
    set({ tags: [meta('a', '1')] })
    const first = sh.update()
    set({ tags: [meta('a', '2')] })
    const second = sh.update()
    expect(first).toContain('window.__PHS=function')
    expect(second).not.toContain('window.__PHS=function')
    expect(second.length).toBeLessThan(200)
    runInline(first)
    runInline(second)
    expect(document.head.querySelector('meta[name="a"]')?.getAttribute('content')).toBe('2')
  })

  it('a nonce\'d inline head script is never re-created by an unrelated update; a changed one is replaced once', () => {
    const { sh, set } = stream('n0nce')
    const analytics: HeadTag = { tag: 'script', key: 'analytics', children: 'window.__runs=(window.__runs||0)+1' }
    set({ tags: [analytics] })
    document.head.innerHTML = sh.shell()
    // What a browser shows for a nonce'd live element (the nonce is hidden).
    const live = document.head.querySelector('script')
    if (!live) throw new Error('the shell script is missing')
    live.setAttribute('nonce', '')

    set({ tags: [analytics, meta('description', 'late')] })
    const script = sh.update()
    expect(script.startsWith('<script nonce="n0nce" data-pyreon-head-stream>')).toBe(true)
    expect(script).not.toContain('__runs')
    runInline(script)
    expect(document.head.querySelector('script')).toBe(live)

    set({ tags: [{ ...analytics, children: 'window.__runs=10' }, meta('description', 'late')] })
    const changed = sh.update()
    expect(changed).toContain('__runs=10')
    runInline(changed)
    const replaced = document.head.querySelector('script')
    expect(replaced).not.toBe(live)
    expect(replaced?.getAttribute('nonce')).toBe('n0nce')
    expect(replaced?.textContent).toBe('window.__runs=10')
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
  })

  it('hydration adopts what the script wrote: no duplicate tags, and the client owns them', () => {
    const { sh, set } = stream()
    sh.shell()
    set({ tags: [{ tag: 'title', key: 'title', children: 'Late' }, meta('description', 'late')], htmlAttrs: { lang: 'cs' } })
    runInline(sh.update())
    const container = document.createElement('div')
    document.body.appendChild(container)
    function Page() {
      useHead({ title: 'Late', meta: [{ name: 'description', content: 'late' }], htmlAttrs: { lang: 'cs' } })
      return h('p', null)
    }
    const dispose = mount(h(HeadProvider, { context: createHeadContext(), children: h(Page, null) }), container)
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
    dispose()
    expect(document.documentElement.getAttribute('lang')).toBeNull()
  })
})

describe('<html> / <body> attributes (#5009 rule)', () => {
  it('htmlAttrs known at the shell are delivered by the first update, only once', () => {
    const { sh, set } = stream()
    set({ tags: [], htmlAttrs: { lang: 'cs' } })
    sh.shell()
    const first = sh.update()
    expect(first).toContain('"a":{"lang":"cs"}')
    expect(first).not.toContain('"s":')
    expect(sh.update()).toBe('')
  })

  it('attributes the shell wrote into its tags are delivered: no update until they change', () => {
    const { sh, set } = stream()
    set({ tags: [], htmlAttrs: { Lang: 'cs' }, bodyAttrs: { 'data-page': 'home' } })
    const seen: unknown[] = []
    sh.shell((html, body) => {
      seen.push(html, body)
      return { html: true, body: true }
    })
    // The writer gets the resolved attributes (the shared name rule applied).
    expect(seen).toEqual([{ lang: 'cs' }, { 'data-page': 'home' }])
    expect(sh.update()).toBe('')
    set({ tags: [], htmlAttrs: { lang: 'en' }, bodyAttrs: { 'data-page': 'home' } })
    const next = sh.update()
    expect(next).toContain('"a":{"lang":"en"}')
    expect(next).not.toContain('"b":')
  })

  it('a tag the shell could not write is delivered by the first update, the other is not', () => {
    const { sh, set } = stream()
    set({ tags: [], htmlAttrs: { lang: 'cs' }, bodyAttrs: { 'data-page': 'home' } })
    sh.shell(() => ({ html: true, body: false }))
    const first = sh.update()
    expect(first).toContain('"b":{"data-page":"home"}')
    expect(first).not.toContain('"a":')
    expect(sh.update()).toBe('')
  })

  it('class is a token list: template and app tokens stay, head removes only its own', () => {
    const { sh, set } = stream()
    document.documentElement.setAttribute('class', 'base')
    sh.shell()
    set({ tags: [], htmlAttrs: { class: 'light base', lang: 'cs' } })
    runInline(sh.update())
    const el = document.documentElement
    expect([...el.classList]).toEqual(['base', 'light'])
    expect(el.getAttribute('data-pyreon-head-class')).toBe('light')
    expect(el.getAttribute('data-pyreon-head-attrs')).toBe('class,lang')
    // The app toggles a theme class of its own.
    el.classList.add('dark')
    set({ tags: [], htmlAttrs: { class: 'contrast' } })
    runInline(sh.update())
    expect([...el.classList]).toEqual(['base', 'dark', 'contrast'])
    expect(el.hasAttribute('lang')).toBe(false)
    set({ tags: [] })
    runInline(sh.update())
    expect([...el.classList]).toEqual(['base', 'dark'])
    expect(el.hasAttribute('data-pyreon-head-attrs')).toBe(false)
    expect(el.hasAttribute('data-pyreon-head-class')).toBe(false)
  })

  it('names are lower-cased, values follow the element rule, handlers and malformed names never reach the DOM', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sh, set } = stream()
    sh.shell()
    set({
      tags: [],
      htmlAttrs: { LANG: 'cs', onclick: 'alert(1)', 'bad name': 'x' },
      bodyAttrs: { 'data-page': 'home', hidden: true, gone: undefined, off: false } as unknown as Record<string, string>,
    })
    runInline(sh.update())
    warn.mockRestore()
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
    expect(document.documentElement.hasAttribute('onclick')).toBe(false)
    expect(document.documentElement.getAttribute('data-pyreon-head-attrs')).toBe('lang')
    expect(document.body.getAttribute('data-page')).toBe('home')
    expect(document.body.getAttribute('hidden')).toBe('')
    expect(document.body.hasAttribute('gone')).toBe(false)
    expect(document.body.hasAttribute('off')).toBe(false)
  })
})

describe('the update script cannot be broken out of', () => {
  it('</script>, <!--, U+2028, quotes and handler attributes stay inert data', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sh, set } = stream('n"1')
    sh.shell()
    const evil = '</script><script>alert(1)</script><!--   " \' `'
    set({
      tags: [
        { tag: 'title', key: 'title', children: evil },
        { tag: 'meta', key: 'd', props: { name: 'd', content: evil } },
        { tag: 'link', key: 'l', props: { rel: 'icon', href: '/i.png', onerror: 'alert(1)' } },
      ],
    })
    const script = sh.update()
    warn.mockRestore()
    expect(script.startsWith('<script nonce="n1" data-pyreon-head-stream>')).toBe(true)
    const body = script.slice(0, -'</script>'.length)
    expect(body).not.toContain('</script')
    expect(body).not.toContain('<!--')
    expect(body).not.toContain(' ')
    runInline(script)
    expect(document.title).toBe(evil)
    expect(document.head.querySelector('meta[name="d"]')?.getAttribute('content')).toBe(evil)
    expect(document.head.querySelector('link')?.hasAttribute('onerror')).toBe(false)
    expect(document.head.querySelectorAll('script')).toHaveLength(0)
  })

  it('does not use innerHTML (Trusted Types: no markup sink)', () => {
    const { sh, set } = stream()
    sh.shell()
    set({ tags: [meta('a', '1')] })
    expect(sh.update()).not.toContain('innerHTML')
  })
})

describe('a head that cannot be serialized', () => {
  it('is reported and left out; shell() and update() never throw', () => {
    const errors: unknown[] = []
    const { sh, set } = stream(undefined, (err) => errors.push(err))
    set({
      tags: [{ tag: 'title', key: 'title', children: 'T' }],
      titleTemplate: () => {
        throw new Error('boom')
      },
    })
    expect(sh.shell()).toBe('')
    set({ tags: [{ tag: 'title', key: 'title', children: 'T2' }] })
    expect(sh.update()).toBe('')
    expect(errors).toHaveLength(1)
  })

  it('without onError, it is logged with a [Pyreon] message', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sh = createStreamHead()
    sh.context.add(Symbol('p'), {
      tags: [{ tag: 'title', key: 'title', children: 'T' }],
      titleTemplate: () => {
        throw new Error('boom')
      },
    })
    expect(sh.shell()).toBe('')
    expect(String(error.mock.calls[0]?.[0])).toMatch(/^\[Pyreon\]/)
    error.mockRestore()
  })
})

describe('createStreamHead: removal, titles, unkeyed tags, late failures', () => {
  it('an entry removed after the shell removes its tags and clears the title', () => {
    const { sh, set } = stream()
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }, meta('description', 'd')] })
    document.head.innerHTML = sh.shell()
    document.title = 'T'
    // What an unmounting component does on the server's context.
    const id = Symbol('page')
    sh.context.add(id, { tags: [meta('robots', 'index')] })
    sh.context.remove(id)
    expect(sh.update(), 'added then removed: nothing to deliver').toBe('')
    set({ tags: [] })
    const script = sh.update()
    expect(script).toContain('"r":["description"]')
    expect(script).toContain('"t":""')
    runInline(script)
    expect(document.head.querySelector('meta[name="description"]')).toBeNull()
    expect(document.title).toBe('')
  })

  it('a title tag with no text is an empty title', () => {
    const { sh, set } = stream()
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }] })
    sh.shell()
    set({ tags: [{ tag: 'title', key: 'title' }] })
    runInline(sh.update())
    expect(document.title).toBe('')
  })

  it('a late <style> gets the nonce; a tag with its own nonce keeps it', () => {
    const { sh, set } = stream('n0nce')
    sh.shell()
    set({
      tags: [
        { tag: 'style', key: 'style-0', children: 'p{color:red}' },
        { tag: 'script', key: 'own', props: { nonce: 'mine' }, children: '' },
      ],
    })
    runInline(sh.update())
    expect(document.head.querySelector('style')?.getAttribute('nonce')).toBe('n0nce')
    expect(document.head.querySelector('style')?.textContent).toBe('p{color:red}')
    expect(document.head.querySelector('script[data-pyreon-head="own"]')?.getAttribute('nonce')).toBe('mine')
  })

  it('a tag without a key cannot be matched on the client, so no update carries it', () => {
    const { sh, set } = stream()
    sh.shell()
    set({ tags: [{ tag: 'meta', key: '', props: { name: 'x', content: '1' } }, { tag: 'meta', props: { name: 'y', content: '2' } }] })
    expect(sh.update()).toBe('')
  })

  it('a head that only fails after the shell is reported once, and later updates stay empty', () => {
    const errors: unknown[] = []
    const { sh, set } = stream(undefined, (err) => errors.push(err))
    set({ tags: [] })
    sh.shell()
    const boom = () => {
      throw new Error('boom')
    }
    set({ tags: [{ tag: 'title', key: 'title', children: 'T' }], titleTemplate: boom })
    expect(sh.update()).toBe('')
    set({ tags: [meta('a', '1')] })
    expect(sh.update()).toBe('')
    expect(errors).toHaveLength(1)

    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const plain = createStreamHead()
    plain.shell()
    plain.context.add(Symbol('p'), { tags: [{ tag: 'title', key: 'title', children: 'T' }], titleTemplate: boom })
    expect(plain.update()).toBe('')
    expect(String(error.mock.calls[0]?.[0])).toMatch(/^\[Pyreon\]/)
    error.mockRestore()
  })
})


describe('createStreamHead: entries resolve in render position order', () => {
  const title = (t: string): HeadEntry => ({ tags: [{ tag: 'title', key: 'title', children: t }] })

  it('a shared key goes to the later position in the tree, whatever the arrival order', () => {
    const positions: Array<StreamPosition | undefined> = [{ path: [2] }, { path: [0, 5] }, { path: [0] }, undefined]
    const sh = createStreamHead({ position: () => positions.shift() })
    const [late, nested, early, outside] = [Symbol('late'), Symbol('nested'), Symbol('early'), Symbol('outside')]
    sh.context.add(late, title('late'))
    sh.context.add(nested, title('nested'))
    sh.context.add(early, title('early'))
    expect(sh.shell()).toContain('<title>late</title>')
    // Re-registering keeps the first position.
    sh.context.add(early, title('early again'))
    expect(sh.update()).toBe('')
    sh.context.remove(late)
    expect(sh.update()).toContain('"t":"nested"')
    // No position (outside a render): after everything ranked so far.
    sh.context.add(outside, title('outside'))
    expect(sh.update()).toContain('"t":"outside"')
  })

  it('without a position source, arrival order (a synchronous render is in tree order)', () => {
    const sh = createStreamHead()
    sh.context.add(Symbol('a'), title('a'))
    sh.context.add(Symbol('b'), title('b'))
    expect(sh.shell()).toContain('<title>b</title>')
  })
})

describe('one rejected attribute does not stop the update or strand the script', () => {
  it('the script removes itself first; the rest of the delta still applies', () => {
    const { sh, set } = stream()
    sh.shell()
    set({
      tags: [meta('first', '1'), { tag: 'link', key: 'canonical', props: { rel: 'canonical', 'data-bad': 'x', href: '/c' } }, meta('last', '3')],
      htmlAttrs: { 'data-bad': 'y', lang: 'cs' },
    })
    const script = sh.update()
    const container = document.createElement('div')
    container.id = 'app'
    document.body.appendChild(container)
    const el = document.createElement('script')
    container.appendChild(el)
    // An engine that rejects one attribute name.
    const real = Element.prototype.setAttribute
    const spy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name: string, value: string) {
      if (name === 'data-bad') throw new DOMException('rejected', 'InvalidCharacterError')
      real.call(this, name, value)
    })
    const current = vi.spyOn(document, 'currentScript', 'get').mockReturnValue(el)
    try {
      expect(() => runInline(script)).not.toThrow()
    } finally {
      spy.mockRestore()
      current.mockRestore()
    }
    expect(container.contains(el)).toBe(false)
    expect(document.head.querySelector('meta[name="first"]')).not.toBeNull()
    expect(document.head.querySelector('meta[name="last"]')).not.toBeNull()
    const link = document.head.querySelector('link[rel="canonical"]')
    expect(link?.getAttribute('href')).toBe('/c')
    expect(link?.hasAttribute('data-bad')).toBe(false)
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
  })

  it('a later update whose applier throws has still removed itself', () => {
    const { sh, set } = stream()
    sh.shell()
    set({ tags: [meta('a', '1')] })
    runInline(sh.update())
    set({ tags: [meta('a', '2')] })
    const script = sh.update()
    const el = document.createElement('script')
    document.body.appendChild(el)
    ;(window as { __PHS?: unknown }).__PHS = () => {
      throw new Error('applier failed')
    }
    const current = vi.spyOn(document, 'currentScript', 'get').mockReturnValue(el)
    try {
      expect(() => runInline(script)).toThrow('applier failed')
    } finally {
      current.mockRestore()
    }
    expect(el.isConnected).toBe(false)
  })
})

describe('createStreamHead: entries of a subtree that left the document are retracted', () => {
  const title = (t: string, meta?: string): HeadEntry => ({
    tags: [{ tag: 'title', key: 'title', children: t }, ...(meta ? [{ tag: 'meta', key: meta, props: { name: meta, content: '1' } } satisfies HeadTag] : [])],
  })

  it('a fallback never overrides an outside key; its own key is kept until it dies, then retracted', () => {
    let fallbackLive = true
    const positions: StreamPosition[] = [{ path: [0] }, { path: [1, 0], fallback: true, live: () => fallbackLive }]
    const sh = createStreamHead({ position: () => positions.shift() })
    sh.context.add(Symbol('shell'), title('Page'))
    sh.context.add(Symbol('fallback'), title('Loading', 'fb'))
    const shell = sh.shell()
    expect(shell).toContain('<title>Page</title>')
    expect(shell).toContain('name="fb"')
    expect(sh.update()).toBe('')
    fallbackLive = false
    const update = sh.update()
    expect(update).toContain('"r":["fb"]')
    expect(update).not.toContain('"t":')
    expect(sh.update()).toBe('')
  })

  it('the fallback rule holds whatever the arrival and tree order of the two', () => {
    for (const order of [['fallback', 'shell'], ['shell', 'fallback']] as const) {
      const pos: Record<string, StreamPosition> = { shell: { path: [5] }, fallback: { path: [0, 0], fallback: true } }
      const queue = order.map((k) => pos[k])
      const sh = createStreamHead({ position: () => queue.shift() })
      for (const k of order) sh.context.add(Symbol(k), title(k === 'shell' ? 'Page' : 'Loading'))
      expect(sh.shell(), order.join()).toContain('<title>Page</title>')
    }
  })

  it('discarded content: its entries are retracted, the title falls back to the next live provider', () => {
    let contentLive = true
    const positions: StreamPosition[] = [{ path: [0] }, { path: [1, 1], live: () => contentLive }]
    const sh = createStreamHead({ position: () => positions.shift() })
    sh.context.add(Symbol('shell'), title('Page'))
    sh.shell()
    sh.context.add(Symbol('content'), title('Late', 'late'))
    expect(sh.update()).toContain('"t":"Late"')
    contentLive = false
    const update = sh.update()
    expect(update).toContain('"t":"Page"')
    expect(update).toContain('"r":["late"]')
  })
})

