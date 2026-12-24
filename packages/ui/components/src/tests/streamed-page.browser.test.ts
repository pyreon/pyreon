/**
 * Real-Chromium lock: a streamed page looks like the same page sent as one
 * string, from the first paint until all of its code is there.
 *
 * The styles of a stream used to stay in the app's container, where hydration
 * removes what no component claims. The content of a late boundary keeps its
 * place until its code arrives, and stood there without styles.
 *
 * Every page is what the server sends (`streamed-page.test.ts`), in a document
 * of its own, so its scripts run while it is parsed and the styler of the page
 * finds the tags as it does in an app.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import sent from './fixtures/streamed-page.json'
import { APP_CSS } from './streamed-page.fixture'

type AppWindow = Window & {
  arrive: Record<'first' | 'second', () => void>
  go: (path: string) => Promise<unknown>
  hydrated?: boolean
}

const CLIENT = new URL('./streamed-page.client.ts', import.meta.url).href
const SECOND = '<style data-pyreon-stream="1"'
const IDS = ['themed', 'base', 'first', 'first-big', 'first-themed', 'slow', 'second']

/** A page that is still loading: `more` is the next part from the server, `end` the last. */
class Page {
  readonly errors: string[] = []
  private readonly frame = document.body.appendChild(document.createElement('iframe'))
  readonly doc = this.frame.contentDocument as Document
  readonly win = this.frame.contentWindow as unknown as AppWindow
  private readonly start: string

  constructor(head = '', entry = 'defer', path = '/') {
    this.doc.open()
    this.win.addEventListener('error', (e) => this.errors.push(e.message))
    this.doc.addEventListener('securitypolicyviolation', (e) => this.errors.push(`${e.effectiveDirective} refused ${e.blockedURI}`))
    this.start = `${head}<script nonce="n0nce">history.replaceState(null, "", "${path}")</script><script nonce="n0nce" type="module" ${entry} src="${CLIENT}"></script>`
  }

  more(html: string): this {
    this.doc.write(html.replace('<head>', () => `<head>${this.start}`))

    return this
  }

  end(html: string): this {
    this.more(html)
    this.doc.close()

    return this
  }

  hydrated = () => vi.waitUntil(() => this.win.hydrated, { timeout: 10_000 })

  $ = (id: string) => this.doc.getElementById(id)

  style = (id: string): string => {
    const el = this.$(id)
    if (!el) return 'not on the page'
    const { color, padding } = this.win.getComputedStyle(el)

    return `${color}, padding ${padding}`
  }

  look = (ids = IDS): Record<string, string> => Object.fromEntries(ids.map((id) => [id, this.style(id)]))

  /** The code of a late component arrives, and the component takes over its content. */
  async arrive(name: 'first' | 'second'): Promise<void> {
    this.win.arrive[name]()
    await new Promise((done) => setTimeout(done, 20))
  }

  /** Every page ends here: whatever the browser refused or threw fails the test. */
  close(): void {
    this.frame.remove()
    if (this.errors.length > 0) throw new Error(this.errors.join('\n'))
  }
}

const LOOK = {
  themed: 'rgb(200, 0, 0), padding 0px',
  base: 'rgb(9, 9, 9), padding 1px',
  first: 'rgb(9, 9, 9), padding 5px',
  'first-big': 'rgb(1, 2, 3), padding 9px',
  'first-themed': 'rgb(200, 0, 0), padding 0px',
  slow: 'rgb(9, 9, 9), padding 4px',
  second: 'rgb(6, 6, 6), padding 6px',
}

const NIGHT = { ...LOOK, themed: 'rgb(0, 200, 0), padding 0px', 'first-themed': 'rgb(0, 200, 0), padding 0px' }

describe('a streamed page', () => {
  let page: Page
  afterEach(() => page.close())

  it.each(['stream', 'early head'] as const)('late content keeps its styles until its code arrives: %s', async (name) => {
    page = new Page().end(sent[name])
    const server = IDS.map(page.$)
    expect(page.look()).toEqual(LOOK)
    await page.hydrated()
    expect(page.look()).toEqual(LOOK)
    await page.arrive('first')
    expect(page.look()).toEqual(LOOK)
    await page.arrive('second')
    expect(page.look()).toEqual(LOOK)
    // The server's own nodes, and nothing of the stream is left in the app.
    expect(IDS.filter((id, i) => page.$(id) !== server[i])).toEqual([])
    expect(page.doc.querySelectorAll('body style, body script, body template')).toHaveLength(0)
    // The client took over the rules of every part, and wrote none of them again.
    const rules = [...page.doc.querySelectorAll('style')].flatMap((tag) => [...tag.sheet!.cssRules]).map((rule) => rule.cssText)
    expect(rules.filter((rule, i) => rules.indexOf(rule) !== i)).toEqual([])
  })

  it.each(['stream', 'early head'] as const)('a change of the theme reaches every part: %s', async (name) => {
    page = new Page().end(sent[name])
    await page.hydrated()
    page.$('theme')!.click()
    expect(page.look()).toEqual(NIGHT)
    await page.arrive('first')
    await page.arrive('second')
    expect(page.look()).toEqual(NIGHT)
    expect(page.doc.querySelectorAll('[data-pyreon-vars]')).toHaveLength(1)
  })

  it.each(['late theme', 'late theme as one string'] as const)('a style of the app wins against a variable of the theme: %s', (name) => {
    page = new Page().end(sent[name])
    expect(page.style('themed')).toBe('rgb(0, 0, 200), padding 0px')
  })

  it('a component that only the browser shows wins against the one it extends', async () => {
    page = new Page().end(sent.stream)
    await page.hydrated()
    page.$('more')!.click()
    expect(page.style('client-only')).toBe('rgb(1, 2, 3), padding 7px')
    await page.arrive('first')
    expect(page.style('client-only')).toBe('rgb(1, 2, 3), padding 7px')
  })

  it.each(['string', 'stream', 'early head'] as const)('the app stylesheet wins behind the slot and loses in front of it: %s', async (mode) => {
    const inFront = sent[mode].replace(APP_CSS, '').replace('<title>', () => `${APP_CSS}<title>`)
    for (const [html, look] of [
      [sent[mode], LOOK],
      [inFront, { ...LOOK, base: 'rgb(1, 2, 3), padding 1px', first: 'rgb(5, 5, 5), padding 5px', slow: 'rgb(4, 4, 4), padding 4px' }],
    ] as const) {
      page?.close()
      page = new Page().end(html)
      expect(page.look()).toEqual(look)
      await page.hydrated()
      expect(page.look()).toEqual(look)
      await page.arrive('first')
      expect(page.look()).toEqual(look)
    }
  })

  it('a policy that allows only the nonce lets every part of the page in', async () => {
    const policy = "script-src 'nonce-n0nce'; style-src 'nonce-n0nce'"
    page = new Page(`<meta http-equiv="Content-Security-Policy" content="${policy}">`).end(sent.stream)
    expect(page.look()).toEqual(LOOK)
    await page.hydrated()
    await page.arrive('first')
    expect(page.look()).toEqual(LOOK)
    // The policy is in force: a tag without the nonce does nothing.
    const refused = page.doc.createElement('style')
    refused.textContent = 'p { color: rgb(0, 0, 1) !important; }'
    page.doc.head.append(refused)
    expect(page.look()).toEqual(LOOK)
    await vi.waitFor(() => expect(page.errors).toEqual(['style-src-elem refused inline']))
    page.errors.length = 0
  })

  it('the last part comes after hydration', async () => {
    const cut = sent.stream.indexOf(SECOND)
    page = new Page('', 'async').more(sent.stream.slice(0, cut))
    await page.hydrated()
    const waiting = { ...LOOK, second: 'not on the page' }
    expect(page.look()).toEqual(waiting)
    page.end(sent.stream.slice(cut))
    // Its styles are in the head, in front of the rules of the client. The app
    // has the boundary by now, so the content shows once its code is there.
    expect(page.doc.querySelector('style[data-pyreon-stream="1"] ~ style[data-pyreon-styler]')).not.toBeNull()
    expect(page.look()).toEqual(waiting)
    await page.arrive('second')
    expect(page.look()).toEqual(LOOK)
    page.$('theme')!.click()
    expect(page.look()).toEqual(NIGHT)
  })

  const PARTS = {
    base: 'rgb(9, 9, 9), padding 1px',
    between: 'rgb(9, 9, 9), padding 12px',
    meanwhile: 'rgb(7, 7, 7), padding 11px',
    failed: 'rgb(9, 9, 9), padding 13px',
    row: 'rgb(7, 7, 7), padding 14px',
    behind: 'rgb(7, 7, 7), padding 15px',
    big: 'rgb(1, 2, 3), padding 9px',
  }

  it.each([
    ['behind the slot', APP_CSS, PARTS],
    ['in front of it', '', { ...PARTS, base: 'rgb(1, 2, 3), padding 1px', between: 'rgb(7, 7, 7), padding 12px', failed: 'rgb(7, 7, 7), padding 13px' }],
  ])('what is on the page has its styles after every part, the app stylesheet %s', async (_name, css, look) => {
    const placed = (html: string) => (css === '' ? html.replace(APP_CSS, '').replace('<title>', () => `${APP_CSS}<title>`) : html)
    const ids = Object.keys(look)
    page = new Page('', 'defer', '/parts')
    const seen: string[][] = []
    for (const part of sent.parts) {
      page.more(placed(part))
      const here = ids.filter(page.$)
      seen.push(here)
      expect(page.look(here)).toEqual(Object.fromEntries(Object.entries(look).filter(([id]) => here.includes(id))))
    }
    // Everything came, one after the other, and the row after the boundary behind it.
    expect(seen.map((here) => here.length)).toEqual([...seen.map((here) => here.length)].sort((a, b) => a - b))
    expect(seen.some((here) => here.includes('meanwhile') && !here.includes('row'))).toBe(true)
    page.doc.close()
    expect(page.look(ids)).toEqual(look)
    const server = ids.map(page.$)
    await page.hydrated()
    expect(page.look(ids)).toEqual(look)
    expect(ids.filter((id, i) => page.$(id) !== server[i])).toEqual([])
    expect(page.doc.querySelectorAll('body style, body script, body template')).toHaveLength(0)
    page.close()
    page = new Page('', 'defer', '/parts').end(placed(sent['parts as one string'].join('')))
    expect(page.look(ids)).toEqual(look)
  })

  it('the reader goes to another page before the last part came', async () => {
    const cut = sent.stream.indexOf(SECOND)
    page = new Page('', 'async').more(sent.stream.slice(0, cut))
    await page.hydrated()
    await page.win.go('/other')
    await vi.waitFor(() => expect(page.style('other')).toBe('rgb(200, 0, 0), padding 0px'))
    page.end(sent.stream.slice(cut))
    expect(page.style('other')).toBe('rgb(200, 0, 0), padding 0px')
    expect(page.look()).toEqual(Object.fromEntries(IDS.map((id) => [id, 'not on the page'])))
  })
})
