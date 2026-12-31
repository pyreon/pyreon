/**
 * Compile-to-string SSR fast path — RENDER-FUZZ byte-identity gate.
 *
 * A seeded generator builds a small ELIGIBLE element tree TWICE from one spec:
 * as JSX source (compiled with `ssrTemplate: true` → `_ssr(...)`, then eval'd)
 * and as the hand-built h() oracle (the current proven SSR shape, applying the
 * SAME wrap rules the compiler does — dynamic children at recursed positions
 * wrap → `<!--$-->` markers; `.map` items are plain value children). Every seed
 * asserts `renderToString(fast) === renderToString(oracle)`.
 *
 * This gives combinatoric coverage (attr ordering, nesting, text/hole/element
 * interleaving, escaping in every position) that the hand-written differential
 * cases can't. The generator produces ONLY eligible shapes, so `_ssr` is always
 * taken — a seed whose compiled output lacks `_ssr(` fails loudly.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import type { VNode, VNodeChild } from '@pyreon/core'
import { _fuse, h } from '@pyreon/core'
import type { Signal } from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'
import { _esc, _escSole, _ssr, _ssrAttr, _ssrAttrGen, _ssrAttrUrl, _ssrChildren, _ssrDeferred, _ssrItem, _ssrRows, renderToString } from '@pyreon/runtime-server'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)]!

// Runtime context shared by BOTH representations. The signal reads / bare refs
// / map arrays resolve to these at render time.
interface FuzzCtx {
  data: Record<string, string>
  sigs: Record<string, Signal<string>>
  arrs: Record<string, Record<string, string>[]>
}

// Value pool with tricky characters — exercises escaping in every position.
// Used for TEXT children (emitted as JS string-literal expr children, so the
// value reaches the renderer verbatim — no JSX entity decoding).
const STRINGS = ['plain', 'a<b>', 'x & y', `q"'z`, 'space here', '&amp;', '', '<script>']
// Attribute values are put VERBATIM into `attr="…"` JSX. To keep fast (oxc-
// parsed) and oracle (spec value) reading the SAME value, exclude `"` (closes
// the quote) and `&` (JSX entity-decoding ambiguity). `<`/`>`/`'`/space still
// exercise bake-time escaping (escapeHtmlSsr) on both sides.
const ATTR_STRINGS = ['plain', 'a<b>', 'x y z', `it's ok`, '', 'space here', '<script>']
const TAGS = ['div', 'span', 'section', 'p', 'ul', 'li', 'main', 'b', 'em', 'article']
// `onclick` is a LOWERCASE handler the h() path drops by name — the fast
// path must drop it too (a string value would otherwise bake a live handler).
const ATTR_NAMES = ['class', 'id', 'title', 'data-x', 'role', 'aria-label', 'lang', 'onclick']
// camelCase / renamed names exercise `_ssrAttr`'s toAttrName mapping (dynamic
// attrs only — the compiler can't bake a renamed name).
const DYN_ATTR_NAMES = ['class', 'id', 'title', 'data-x', 'tabIndex', 'className', 'aria-label', 'onclick']
// Literal `{false}` attrs: presence attrs OMIT, aria attrs and draggable render `="false"`.
const FALSE_ATTR_NAMES = ['hidden', 'aria-hidden', 'draggable', 'title']

type AttrSpec = { name: string; value: string; dyn: boolean; ref?: string; lit?: 'false' }

type Node =
  | { k: 'text'; s: string }
  | { k: 'bare'; ref: string }
  | { k: 'sig'; ref: string }
  | { k: 'map'; ref: string; item: ElNode }
  | { k: 'cond'; sigCond: boolean; cref: string; shape: 'and' | 'ternEl' | 'ternNull'; a: ElNode; b: ElNode | null }
  | ElNode

interface ElNode {
  k: 'el'
  tag: string
  attrs: AttrSpec[]
  children: Node[]
}

// mode 'recursed' | 'mapitem' — mapitem children are plain value children.
function genEl(r: () => number, depth: number, mode: 'recursed' | 'mapitem'): ElNode {
  const tag = pick(r, TAGS)
  const attrs: AttrSpec[] = []
  const nAttrs = Math.floor(r() * 3)
  const used = new Set<string>()
  for (let i = 0; i < nAttrs; i++) {
    // ~40% dynamic (a dep member access → `_ssrAttr`); else a static literal.
    const dyn = r() < 0.4
    const name = pick(r, dyn ? DYN_ATTR_NAMES : ATTR_NAMES)
    if (used.has(name)) continue
    used.add(name)
    if (dyn) attrs.push({ name, value: '', dyn: true, ref: pick(r, ['f0', 'f1', 'f2']) })
    else attrs.push({ name, value: pick(r, ATTR_STRINGS), dyn: false })
  }
  if (r() < 0.2) {
    const name = pick(r, FALSE_ATTR_NAMES)
    if (!used.has(name)) attrs.push({ name, value: '', dyn: false, lit: 'false' })
  }
  const children: Node[] = []
  const nKids = depth >= 3 ? Math.floor(r() * 2) : 1 + Math.floor(r() * 2)
  for (let i = 0; i < nKids; i++) children.push(genChild(r, depth, mode))

  return { k: 'el', tag, attrs, children }
}

function genChild(r: () => number, depth: number, mode: 'recursed' | 'mapitem'): Node {
  const roll = r()
  if (depth >= 3 || roll < 0.35) return { k: 'text', s: pick(r, STRINGS) }
  if (roll < 0.5) return { k: 'bare', ref: pick(r, ['f0', 'f1', 'f2']) }
  // Signals only in recursed positions (mapitem signal reads are a rarer shape
  // the oracle would need extra care for; conservative here).
  if (roll < 0.62 && mode === 'recursed') return { k: 'sig', ref: pick(r, ['s0', 's1']) }
  if (roll < 0.75 && mode === 'recursed')
    return { k: 'map', ref: pick(r, ['a0', 'a1']), item: genEl(r, depth + 1, 'mapitem') }
  // Conditional DOM-element child (`cond && <el>` / `cond ? <el> : <el|null>`) —
  // exercises the SSR conditional-element lowering. The condition is a SIGNAL
  // read (→ shouldWrap, markers when non-sole) or a plain dep (→ eager value,
  // no markers); truthy AND falsy refs so both branches render. The branch
  // element(s) are ordinary recursed elements (rendered standalone via
  // `renderNode`/`_esc`). Recursed positions only.
  if (roll < 0.86 && mode === 'recursed' && depth < 3) {
    const sigCond = r() < 0.5
    const cref = sigCond ? pick(r, ['s0', 's2']) : pick(r, ['f0', 'f3'])
    const shapeRoll = r()
    const shape = shapeRoll < 0.4 ? 'and' : shapeRoll < 0.7 ? 'ternEl' : 'ternNull'

    return {
      k: 'cond',
      sigCond,
      cref,
      shape,
      a: genEl(r, depth + 1, 'recursed'),
      b: shape === 'ternEl' ? genEl(r, depth + 1, 'recursed') : null,
    }
  }

  return genEl(r, depth + 1, mode)
}

// ── spec → JSX source ────────────────────────────────────────────────────────
// ATTR_STRINGS carries no `"`/`&`, so the value is verbatim-safe in `attr="…"`.
function attrSrc(a: AttrSpec): string {
  if (a.lit === 'false') return `${a.name}={false}`
  return a.dyn ? `${a.name}={data.${a.ref}}` : `${a.name}="${a.value}"`
}

function elSrc(el: ElNode): string {
  const attrs = el.attrs.map((a) => ` ${attrSrc(a)}`).join('')
  const kids = el.children.map(childSrc).join('')
  return `<${el.tag}${attrs}>${kids}</${el.tag}>`
}

function childSrc(n: Node): string {
  switch (n.k) {
    case 'text':
      // JSX text can't contain raw `{`/`}`/`<`; use a string-literal expr child
      // for tricky characters so the JSX parser accepts it. renderNode escapes.
      return `{${JSON.stringify(n.s)}}`
    case 'bare':
      return `{data.${n.ref}}`
    case 'sig':
      return `{${n.ref}()}`
    case 'map':
      return `{${n.ref}.map((it) => ${elSrc(n.item)})}`
    case 'cond': {
      const cond = n.sigCond ? `${n.cref}()` : `data.${n.cref}`
      if (n.shape === 'and') return `{${cond} && ${elSrc(n.a)}}`
      const els = n.shape === 'ternNull' ? 'null' : elSrc(n.b!)

      return `{${cond} ? ${elSrc(n.a)} : ${els}}`
    }
    case 'el':
      return elSrc(n)
  }
}

// ── spec → h() oracle (applies the h()-path wrap rules) ──────────────────────
// `client`: what the CLIENT makes of this element, as the compiler tracks it
// (`ssrClient`):
//   'in':   part of a client `_tpl`. Every non-sole, non-literal child is a
//           `<!>` placeholder, and a FIXED one is bracketed in one range on the
//           server (#4385 D). A conditional's branch elements and `.map` items
//           are template holes the client PRESERVES and walks, so each is
//           'walk' again (`clientWalksHole`).
//   'walk': walked outside a template. The element is a template root, unless
//           something in it keeps it on the h() path (`clientTemplates`); then
//           there are no placeholders and so no ranges, and its element
//           children are walked in turn.
//   'raw':  sliced as raw source (a wrapped expression of an h() element, a
//           `.map` item under one): never a template.
type Client = 'in' | 'walk' | 'raw'

/** A lowercase handler name keeps the element, and every template around it, on the h() path. */
function clientTemplates(el: ElNode): boolean {
  return !el.attrs.some((a) => a.name === 'onclick') && el.children.every((n) => n.k !== 'el' || clientTemplates(n))
}

function elOracle(
  el: ElNode,
  ctx: FuzzCtx,
  mode: 'recursed' | 'mapitem',
  client: Client,
  it?: Record<string, string>,
): VNode {
  const props: Record<string, unknown> = {}
  // A dynamic attr is a dep member access (`data.fN`) — NOT wrapped (deps
  // aren't signals), so the h() oracle passes the bare value; renderProp does
  // the escaping/name-map/cx in both paths.
  for (const a of el.attrs) props[a.name] = a.lit === 'false' ? false : a.dyn ? ctx.data[a.ref!] : a.value
  // TEXT FUSION — mirror the compiler's `fuseTextChildren`: children that are
  // ONLY text / literal / `data.fN` / `sN()` parts, with at least one signal
  // read and at least two parts after adjacent-text folding, become ONE
  // accessor child `() => _fuse(...)` on both the h() and the `_ssr` emit.
  const fusable =
    el.children.length >= 2 &&
    el.children.every((n) => n.k === 'text' || n.k === 'bare' || n.k === 'sig') &&
    el.children.some((n) => n.k === 'sig')
  if (fusable) {
    const parts: (() => unknown)[] = []
    let lastText: { s: string } | null = null
    for (const n of el.children) {
      if (n.k === 'text') {
        if (n.s === '') continue
        if (lastText !== null) lastText.s += n.s
        else {
          const t = { s: n.s }
          lastText = t
          parts.push(() => t.s)
        }
        continue
      }
      lastText = null
      if (n.k === 'bare') {
        const ref = n.ref
        parts.push(() => ctx.data[ref])
      } else if (n.k === 'sig') {
        const s = ctx.sigs[n.ref]!
        parts.push(() => s())
      }
    }
    if (parts.length >= 2) {
      const fused = () => _fuse(...parts.map((p) => p()))
      return h(el.tag, Object.keys(props).length ? props : null, fused as never)
    }
  }
  const own: Client = client === 'walk' && clientTemplates(el) ? 'in' : client
  const pos = { client: own, placeholder: own === 'in' && !staticallyFused(el.children) && el.children.length !== 1 }
  const kids = el.children.map((n) => childOracle(n, ctx, mode, it, pos))

  return h(el.tag, Object.keys(props).length ? props : null, ...kids)
}

// The client's STATIC text fusion (`fuseTextChildren(el, true)`): only text and
// value children, two or more parts after folding adjacent literal text (an
// empty literal folds away). Such an element has no placeholder.
function staticallyFused(children: Node[]): boolean {
  if (children.length < 2 || !children.every((n) => n.k === 'text' || n.k === 'bare' || n.k === 'sig')) {
    return false
  }
  let parts = 0
  let lastLit = false
  for (const n of children) {
    if (n.k !== 'text') {
      lastLit = false
      parts++
    } else if (n.s !== '' && !lastLit) {
      parts++
      lastLit = true
    }
  }

  return parts >= 2
}

// Mirror the compiler's `isDynamic` for the fuzz spec: a child is dynamic iff
// it contains a non-pure CALL (a signal read `sN()` or a `.map`). A `data.fN`
// member on a non-props identifier is NOT dynamic (same as `isDynamic`'s
// props-only member rule), and the generated dynamic ATTRS are all `data.fN`
// members — so only child calls contribute. `shouldWrap` = `isDynamic`, so this
// decides whether the h() path wraps a child in an accessor (→ markers).
function nodeIsDynamic(n: Node): boolean {
  switch (n.k) {
    case 'text':
    case 'bare':
      return false
    case 'sig':
    case 'map':
      return true
    case 'cond':
      return n.sigCond || nodeIsDynamic(n.a) || (n.b !== null && nodeIsDynamic(n.b))
    case 'el':
      return n.children.some(nodeIsDynamic)
  }
}

function childOracle(
  n: Node,
  ctx: FuzzCtx,
  mode: 'recursed' | 'mapitem',
  it: Record<string, string> | undefined,
  { client, placeholder }: { client: Client; placeholder: boolean },
): VNodeChild {
  switch (n.k) {
    case 'text':
      return n.s
    case 'bare':
      // In mapitem mode a `data.fN` ref still resolves to ctx.data; in the map
      // the item element's own children use the `it` param, not data — but our
      // generator only puts `bare`(data) refs, `text`, and nested els in items,
      // so `it` is unused for values. (The map RECEIVER uses `it`.)
      // A placeholder child is bracketed: `_slot(data.fN)` is an accessor.
      if (placeholder) {
        const v = ctx.data[n.ref]
        return () => v
      }

      return ctx.data[n.ref]
    case 'sig': {
      const s = ctx.sigs[n.ref]!
      return () => s() // recursed: wrapped → markers
    }
    case 'map': {
      const arr = ctx.arrs[n.ref]!
      // recursed .map is wrapped (markers). Under a templated element the
      // callback is walked, so each item is a template root with recursed
      // children; under an h() element it is a slice whose children are values.
      if (client === 'in') return () => arr.map((item) => elOracle(n.item, ctx, 'recursed', 'walk', item))
      return () => arr.map((item) => elOracle(n.item, ctx, 'mapitem', 'raw', item))
    }
    case 'cond': {
      // The branch VALUE the h() path produces: the taken element (an eager
      // VNode) or the other operand (`null` / the second element / the falsy
      // condition value returned by `&&`). A SIGNAL condition is dynamic, so
      // the h() path WRAPS the child in an accessor (`() => …`) → renderNode
      // adds `<!--$-->…<!--/$-->` when non-sole / elides when sole; a plain-dep
      // condition is eager (no wrap). This mirrors the `sig` vs `bare` split
      // above, applied to the conditional expression as a whole.
      // Every generated condition is DYNAMIC — a member read (`data.fN`) or a
      // signal call (`sN()`) — so `isDynamic(conditional)` is always true and
      // the h() path ALWAYS wraps the child in an accessor (`shouldWrap` =
      // `isDynamic`). renderNode then adds `<!--$-->…<!--/$-->` when non-sole
      // and elides them when sole — which the fast path mirrors exactly
      // (markers baked on the `should_wrap` branch, `_escSole` on the sole
      // one). So wrap unconditionally; `sigCond` only chose the src condition.
      const cval: string = n.sigCond ? ctx.sigs[n.cref]!() : ctx.data[n.cref]!
      // A branch under a templated element is walked: a template root itself.
      // Under an h() element it is walked only when the child is not wrapped.
      const walked = client === 'in' || (client === 'walk' && !nodeIsDynamic(n))
      const branch = (): VNode | string | null => {
        const a = elOracle(n.a, ctx, 'recursed', walked ? 'walk' : 'raw', it)
        if (n.shape === 'and') return cval && a
        const b = n.shape === 'ternNull' ? null : elOracle(n.b!, ctx, 'recursed', walked ? 'walk' : 'raw', it)

        return cval ? a : b
      }
      // Wrap in an accessor iff the h() path would (`shouldWrap` = `isDynamic`).
      // renderNode then adds `<!--$-->…<!--/$-->` when non-sole / elides when
      // sole, mirroring the fast path's `should_wrap` bake vs `_escSole`.
      return nodeIsDynamic(n) || placeholder ? () => branch() : branch()
    }
    case 'el':
      return elOracle(n, ctx, mode, client, it)
  }
}

// Build a fresh ctx so fast + oracle read identical values.
function makeCtx(): FuzzCtx {
  return {
    data: { f0: 'D<0>', f1: 'd & 1', f2: `d"'2`, f3: '' },
    sigs: { s0: signal('S<0>'), s1: signal('s & 1'), s2: signal('') },
    arrs: {
      a0: [{ id: 'x' }, { id: 'y' }],
      a1: [{ id: '1' }, { id: '2' }, { id: '3' }],
    },
  }
}

function evalFast(src: string, ctx: FuzzCtx): VNode {
  const code = transformJSX_JS(`const Node = ${src}`, 'fuzz.tsx', {
    ssr: true,
    ssrTemplate: true,
  }).code
  if (!code.includes('_ssr(')) throw new Error(`generator produced non-eligible tree:\n${src}`)
  const body = code.replace(/^import\s+.*$/gm, '').trim()
  // eslint-disable-next-line no-new-func
  const fn = new Function(
    '_ssr',
    '_ssrChildren',
    '_ssrItem',
    '_ssrRows',
    '_ssrDeferred',
    '_esc',
    '_escSole',
    '_fuse',
    '_ssrAttr',
    '_ssrAttrGen',
    '_ssrAttrUrl',
    'data',
    's0',
    's1',
    's2',
    'a0',
    'a1',
    `${body}\nreturn Node`,
  )

  return fn(_ssr, _ssrChildren, _ssrItem, _ssrRows, _ssrDeferred, _esc, _escSole, _fuse, _ssrAttr, _ssrAttrGen, _ssrAttrUrl, ctx.data, ctx.sigs.s0, ctx.sigs.s1, ctx.sigs.s2, ctx.arrs.a0, ctx.arrs.a1)
}

// Override with PYREON_FUZZ_SEEDS=5000 when the SSR emit shape changes.
const SEEDS = Math.max(1, Number((process.env as Record<string, string | undefined>).PYREON_FUZZ_SEEDS) || 250)

describe('SSR fast path — render-fuzz byte-identity', () => {
  test(`${SEEDS} seeded eligible trees render byte-identically to h()`, async () => {
    const failures: string[] = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = mulberry32(seed * 2654435761)
      const spec = genEl(r, 0, 'recursed')
      const src = elSrc(spec)
      const fastCtx = makeCtx()
      const slowCtx = makeCtx()
      let fast: string
      let slow: string
      try {
        fast = await renderToString(evalFast(src, fastCtx))
        slow = await renderToString(elOracle(spec, slowCtx, 'recursed', 'walk'))
      } catch (err) {
        failures.push(`seed=${seed} threw: ${(err as Error).message}\n  src=${src}`)
        continue
      }
      if (fast !== slow) {
        failures.push(`seed=${seed}\n  src=${src}\n  fast=${JSON.stringify(fast)}\n  slow=${JSON.stringify(slow)}`)
      }
    }
    if (failures.length > 0) {
      throw new Error(`${failures.length}/${SEEDS} seeds diverged:\n\n${failures.slice(0, 5).join('\n\n')}`)
    }
  })
})
