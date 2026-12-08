/**
 * PARITY: the `<html>` / `<body>` attribute rule exists twice.
 *
 * - `dom.ts` (`syncDom` → `syncElementAttrs` + `syncClassTokens`): the client.
 * - `stream.ts` `APPLIER`: the inline ES5 script a streamed document runs for
 *   attributes that change after the shell. It runs before any module, so it
 *   cannot import `dom.ts`.
 *
 * Both must give the same element for the same sequence of head states, from
 * the same starting element (template attributes, optionally with what the
 * server wrote via `applyDocumentAttrs`) and with the same app writes in
 * between. Each case below runs through both, and every intermediate state is
 * compared: attribute names and values (markers included) and the exact class
 * token order. A divergence in either copy fails here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHeadContext, type HeadEntry } from '../context'
import { syncDom } from '../dom'
import { applyDocumentAttrs, createStreamHead } from '../ssr'

type Attrs = Record<string, unknown>
type Step = { head: { htmlAttrs?: Attrs; bodyAttrs?: Attrs } } | { app: (html: Element, body: Element) => void }

interface Case {
  name: string
  /** The template's own attributes. */
  template?: { html?: Record<string, string>; body?: Record<string, string> }
  /** What the server's head wrote into the shell tags (`applyDocumentAttrs`). */
  server?: { htmlAttrs?: Attrs; bodyAttrs?: Attrs }
  steps: Step[]
}

const CASES: Case[] = [
  {
    name: 'template class + head class, replaced, then dropped',
    template: { html: { class: 'base', lang: 'en' } },
    steps: [{ head: { htmlAttrs: { class: 'dark' } } }, { head: { htmlAttrs: { class: 'light' } } }, { head: {} }],
  },
  {
    name: 'a token head adds, then drops',
    steps: [{ head: { htmlAttrs: { class: 'a b' } } }, { head: { htmlAttrs: { class: 'b  c' } } }, { head: {} }],
  },
  {
    name: 'a token the template has and head also asks for stays when head drops it',
    template: { html: { class: 'base' } },
    steps: [{ head: { htmlAttrs: { class: 'base dark' } } }, { head: {} }],
  },
  {
    name: 'a token the app added is never removed by head, even when head asked for it later',
    steps: [
      { head: { htmlAttrs: { class: 'dark' } } },
      { app: (html) => html.classList.add('user') },
      { head: { htmlAttrs: { class: 'dark user' } } },
      { head: {} },
    ],
  },
  {
    name: 'the app removes a token head owns',
    steps: [
      { head: { htmlAttrs: { class: 'dark wide' } } },
      { app: (html) => html.classList.remove('dark') },
      { head: { htmlAttrs: { class: 'wide' } } },
      { head: {} },
    ],
  },
  {
    name: 'Class / Lang casing',
    template: { html: { class: 'base' } },
    steps: [
      { head: { htmlAttrs: { Class: 'Dark x', Lang: 'cs' } } },
      { head: { htmlAttrs: { CLASS: 'x', lang: 'en' } } },
      { head: {} },
    ],
  },
  {
    name: 'non-string values: null / undefined / false skipped, true bare, others stringified',
    steps: [
      { head: { htmlAttrs: { hidden: true, 'data-n': 3, 'data-z': 0, 'data-u': undefined, 'data-null': null, 'data-f': false } } },
      { head: { htmlAttrs: { hidden: false, 'data-n': 4, 'data-f': true } } },
      { head: {} },
    ],
  },
  {
    name: 'the server wrote class and lang into the shell tags; the client replaces, then drops them',
    template: { html: { class: 'base', lang: 'en' }, body: { class: 'page' } },
    server: { htmlAttrs: { class: 'light', lang: 'cs' }, bodyAttrs: { class: 'home page' } },
    steps: [
      { app: (html) => html.classList.add('user-theme') },
      { head: { htmlAttrs: { class: 'dark', lang: 'cs' }, bodyAttrs: { class: 'home' } } },
      { head: {} },
    ],
  },
  {
    name: '<body> attributes and a non-class attribute the template also had',
    template: { body: { class: 'page', 'data-page': 'template' } },
    steps: [{ head: { bodyAttrs: { class: 'home', 'data-page': 'p' } } }, { head: { bodyAttrs: { 'data-page': 'q' } } }, { head: {} }],
  },
  {
    name: 'event handlers are dropped by both',
    steps: [{ head: { htmlAttrs: { onclick: 'alert(1)', lang: 'cs' } } }, { head: {} }],
  },
]

function attrsText(attrs: Record<string, string> | undefined): string {
  return Object.entries(attrs ?? {}).map(([k, v]) => ` ${k}="${v}"`).join('')
}

/** Reset the live `<html>` / `<body>` to the case's starting element. */
function start(c: Case): void {
  let doc = `<!doctype html><html${attrsText(c.template?.html)}><head></head><body${attrsText(c.template?.body)}></body></html>`
  if (c.server) doc = applyDocumentAttrs(doc, c.server.htmlAttrs, c.server.bodyAttrs)
  const parsed = new DOMParser().parseFromString(doc, 'text/html')
  for (const [live, src] of [[document.documentElement, parsed.documentElement], [document.body, parsed.body]] as const) {
    for (const a of [...live.attributes]) live.removeAttribute(a.name)
    for (const a of [...src.attributes]) live.setAttribute(a.name, a.value)
  }
}

/** The observable state: every attribute (sorted by name) and the class token order. */
function observe(): string {
  return [document.documentElement, document.body]
    .map((el) => {
      const attrs = [...el.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort()
      return `${el.tagName.toLowerCase()}[${attrs.join(' ')}] class=${JSON.stringify(el.getAttribute('class'))}`
    })
    .join(' | ')
}

function entry(step: { htmlAttrs?: Attrs; bodyAttrs?: Attrs }): HeadEntry {
  return { tags: [], ...(step as { htmlAttrs?: Record<string, string>; bodyAttrs?: Record<string, string> }) }
}

/** The client: `syncDom` over a head context, one sync per head step. */
function viaClient(c: Case): string[] {
  start(c)
  const ctx = createHeadContext()
  const id = Symbol('page')
  const out: string[] = []
  for (const step of c.steps) {
    if ('app' in step) step.app(document.documentElement, document.body)
    else {
      ctx.add(id, entry(step.head))
      syncDom(ctx)
    }
    out.push(observe())
  }

  return out
}

/** The stream: the shell (server attributes written into its tags), then one inline update per head step. */
function viaStream(c: Case): string[] {
  start(c)
  delete (window as { __PHS?: unknown }).__PHS
  const sh = createStreamHead()
  const id = Symbol('page')
  if (c.server) sh.context.add(id, entry(c.server))
  sh.shell(() => ({ html: true, body: true }))
  const out: string[] = []
  for (const step of c.steps) {
    if ('app' in step) step.app(document.documentElement, document.body)
    else {
      sh.context.add(id, entry(step.head))
      const script = sh.update()
      if (script !== '') new Function(script.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, ''))()
    }
    out.push(observe())
  }

  return out
}

afterEach(() => {
  for (const el of [document.documentElement, document.body]) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
  }
  delete (window as { __PHS?: unknown }).__PHS
})

describe('stream applier ↔ dom.ts: the same <html> / <body> attribute rule', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const client = viaClient(c)
      const stream = viaStream(c)
      warn.mockRestore()
      // The case exercises something: the element changes along the way.
      expect(new Set(client).size).toBeGreaterThan(1)
      expect(stream).toEqual(client)
    })
  }
})
