/**
 * The browser renders OTHER content than the server sent: seeded pages.
 *
 * The parity fuzzers hydrate a tree over its own HTML. Here a piece of the tree
 * is drawn twice, once for each side, and put at a random depth into random
 * surroundings: an element, a fragment, a component, a `<Show>`, an accessor,
 * rows of a list, an async component. On one of the sides it can be an async
 * component itself. In front of it and behind it stands a neighbour at every
 * depth.
 *
 *   equal      : the page is what a fresh mount of the browser's tree is.
 *   neighbours : each neighbour keeps its element, its control and its text
 *                node; so does an element of the same name at the place itself.
 *   reported   : a page that differed is reported, one that did not is not.
 *   alive      : after every signal changed, it is still what a fresh mount is.
 *   gone       : unmounted, nothing is left.
 *
 * Both writings: `h()`, and the same page as JSX through the real compiler.
 */
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { disableHydrationWarnings, hydrateRoot, mount, onHydrationMismatch } from '../index'
import { backends, evalApp } from './_compiled-app'
import { flip, genSpec, makeSignals, mulberry32, pick, stripComments, toSource, toVNode, type SigInst, type SigSpec, type Spec } from './_hydration-fuzz-grammar'

type Build = (S: SigInst[], client: boolean) => unknown

const written: Record<'h()' | 'compiled', (spec: Spec) => Build> = {
  'h()': (spec) => (S, client) => h((() => toVNode(spec, S, client)) as never, null),
  compiled: (spec) => {
    // As `@pyreon/vite-plugin` compiles it.
    const [, compile] = backends[0]!
    const source = toSource(spec)

    return (S, client) => h(evalApp(compile(source, client ? 'client' : 'server'), { S, C: client }) as never, null)
  },
}

/** `value` in 1 to 3 surroundings, a neighbour on each side of it at every depth. */
function surround(r: () => number, value: Spec, other: Spec, sigs: SigSpec[]): Spec {
  let spec: Spec = { k: 'diff', server: value, client: other }
  const on = (): number => sigs.push({ kind: 'bool', initial: true }) - 1
  for (let depth = 1 + Math.floor(r() * 3), id = 0; depth > 0; depth--) {
    const beside = (x: Spec): Spec[] => [{ k: 'mark', tag: 'nav', id: `a${id}` }, x, { k: 'mark', tag: 'aside', id: `b${id}` }]
    const el = (x: Spec): Spec => ({ k: 'el', tag: 'section', attrs: [], children: beside(x) })
    const kind = pick(r, ['el', 'el', 'sole', 'frag', 'comp', 'show', 'ternary', 'rows', 'late', 'bare', 'last'] as const)
    if (kind === 'sole') spec = { k: 'el', tag: 'section', attrs: [], children: [spec] }
    else if (kind === 'frag') spec = { k: 'frag', children: beside(spec) }
    else if (kind === 'comp') spec = { k: 'comp', rsig: sigs.push({ kind: 'string', initial: 'l' }) - 1, child: { k: 'frag', children: beside(spec) } }
    else if (kind === 'show') spec = { k: 'show', sig: on(), child: { k: 'frag', children: beside(spec) }, fallback: null }
    else if (kind === 'ternary') spec = { k: 'ternary', sig: on(), a: { k: 'frag', children: beside(spec) }, b: { k: 'text', s: 'off' } }
    else if (kind === 'bare') spec = { k: 'bare', child: spec }
    // Not around an async component that only the server has: its number (`<!--$pas1-->`) is that of the component behind it here.
    else if (kind === 'last' && !(spec.k === 'diff' && spec.server.k === 'late')) {
      const [before, , behind] = beside(spec) as [Spec, Spec, Spec]
      spec = { k: 'el', tag: 'section', attrs: [], children: [before, { k: 'bare', child: spec }, { k: 'bare', child: r() < 0.5 ? behind : { k: 'nullchild' } }] }
    }
    else if (kind === 'late') spec = { k: 'late', child: { k: 'frag', children: beside(spec) } }
    else if (kind === 'rows' && spec.k === 'diff') {
      // The row itself is another one, or something in it: in one row or in all of them.
      spec = { k: 'rows', keys: [1, 2, 3], other: pick(r, [[1], [2], [3], [2, 3], [1, 2, 3]]), row: r() < 0.5 ? spec : el(spec) }
    } else spec = el(spec)
    id++
  }

  return { k: 'el', tag: 'main', attrs: [], children: [{ k: 'mark', tag: 'nav', id: 'first' }, spec, { k: 'mark', tag: 'aside', id: 'last' }] }
}

/**
 * Elements and texts, comments aside. White space is no content (`firstReal`), and an attribute that only the server sent stays.
 * Without `attrs` an attribute is no difference: none is reported.
 */
function difference(hydrated: Node, fresh: Node, attrs = true, path = ''): string | null {
  const kids = (el: Node): (Element | string)[] => {
    const out: (Element | string)[] = ['']
    for (const n of el.childNodes) {
      if (n.nodeType === 1) out.push(n as Element, '')
      else if (n.nodeType === 3) out.push((out.pop() as string) + (n as Text).data)
    }

    return out.map((x) => (typeof x === 'string' ? x.replace(/\s+/g, '') : x)).filter((x) => x !== '')
  }
  const a = kids(hydrated)
  const b = kids(fresh)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]
    const y = b[i]
    const at = `${path}/${i}`
    if (x === undefined || y === undefined || typeof x === 'string' || typeof y === 'string') {
      if (x !== y) return `${at}: ${typeof x === 'object' ? x.outerHTML : JSON.stringify(x)} for ${typeof y === 'object' ? y.outerHTML : JSON.stringify(y)}`
      continue
    }
    if (x.localName !== y.localName) return `${at}: <${x.localName}> for <${y.localName}>`
    // `<option selected>` stands for the value of a `<select>`, which only the server writes as markup.
    for (const { name, value } of attrs ? y.attributes : []) if (x.getAttribute(name) !== value) return `${at}: ${name}="${x.getAttribute(name)}" for "${value}"`
    // The text of a `<textarea>` is its value, which stays when the browser's tree has none for it.
    if (x.localName === 'textarea' && (!attrs || !y.hasAttribute('data-pv'))) continue
    const inside = difference(x, y, attrs, `${at}<${x.localName}>`)
    if (inside !== null) return inside
  }

  return null
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

const marksOf = (host: Element): Node[] => [...host.querySelectorAll('[data-m]')].flatMap((m) => [m, m.firstChild as Node, m.lastChild as Node])

async function check(build: Build, sigs: SigSpec[], isSame: boolean, isSilent: boolean): Promise<string | null> {
  const page = async (html: string | null, S: SigInst[]) => {
    const host = document.createElement('div')
    document.body.append(host)
    if (html === null) {
      const end = mount(build(S, true) as never, host)
      await settle()

      return { host, end }
    }
    host.innerHTML = html

    return { host, end: () => {} }
  }
  const done: (() => void)[] = []
  try {
    const html = await renderToString(build(makeSignals(sigs), false) as never)
    const { host } = await page(html, [])
    const S = makeSignals(sigs)
    const F = makeSignals(sigs)
    const fresh = await page(null, F)
    const differed = difference(host, fresh.host, false)
    const marks = marksOf(host)
    const reports: string[] = []
    const off = onHydrationMismatch((m) => reports.push(`${m.actual} -> ${m.expected}`))
    const end = hydrateRoot(host, build(S, true) as never)
    await settle()
    off()
    done.push(() => host.remove(), () => fresh.host.remove())
    const wrong = difference(host, fresh.host)
    if (wrong !== null) return `not equal: ${wrong}`
    if (differed !== null && reports.length === 0 && !isSilent) return `not reported: ${differed}`
    if (isSame && reports.length > 0) return `reported: ${reports[0]}`
    const now = new Set(marksOf(host))
    const lost = marks.filter((m) => !now.has(m))
    if (lost.length > 0) return `lost ${lost.length} of ${marks.length} neighbour nodes`
    flip(sigs, S)
    flip(sigs, F)
    await settle()
    const later = difference(host, fresh.host)
    if (later !== null) return `after a change: ${later}`
    end()
    fresh.end()
    if (host.childNodes.length > 0) return `left after unmount: ${host.innerHTML}`

    return null
  } finally {
    for (const d of done) d()
  }
}

describe.each(['h()', 'compiled'] as const)('the browser renders other content than the server: %s', (writing) => {
  const env = process.env as Record<string, string | undefined>
  const SEEDS = Math.max(1, Number(env.PYREON_FUZZ_SEEDS) || 400)
  const FROM = Number(env.PYREON_FUZZ_FROM) || 1
  const SHOWN = Number(env.PYREON_FUZZ_MAXFAIL) || 5

  it(`${SEEDS} pages, seeds ${FROM} to ${FROM + SEEDS - 1}`, { timeout: 60_000 + SEEDS * 150 }, async () => {
    disableHydrationWarnings()
    const wrong: string[] = []
    for (let seed = FROM; seed < FROM + SEEDS && wrong.length < SHOWN; seed++) {
      const r = mulberry32(seed)
      const sigs: SigSpec[] = []
      const server = genSpec(r, 2, sigs)
      const other = r()
      const client: Spec = other < 0.1 ? { k: 'nullchild' } : other < 0.2 ? server : genSpec(r, 2, sigs)
      // In every third page one side has an async component around it. Of numbers of its own, so that a seed keeps its page.
      const side = mulberry32(-seed)()
      const late = (child: Spec, is: boolean): Spec => (is ? { k: 'late', child } : child)
      const spec = surround(r, late(server, side < 0.16), late(client, side > 0.84), sigs)
      const isLate = side < 0.16 || side > 0.84
      // In a place that is empty on the server, an async component is no difference yet when the accessor compares it.
      const isSilent = side > 0.84 && stripComments(await renderToString(written['h()'](server)(makeSignals(sigs), false) as never)).trim() === ''
      const result = await check(written[writing](spec), sigs, client === server && !isLate, isSilent).catch((e: unknown) => `threw ${String(e)}`)
      if (result !== null) wrong.push(`seed ${seed}: ${result}\n    ${toSource(spec).split('App = () => ')[1]}`)
    }
    expect(wrong.join('\n')).toBe('')
  })
})
