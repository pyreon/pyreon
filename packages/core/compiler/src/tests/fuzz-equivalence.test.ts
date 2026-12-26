/**
 * Seeded differential fuzz — JS ↔ Rust byte-equivalence at breadth.
 *
 * The hand-curated equivalence corpus (native-equivalence.test.ts, r20 sweep)
 * locks KNOWN shapes; this gate locks the COMBINATORIC space between them. A
 * grammar-based generator produces components mixing signals (bare + called,
 * shadowed + not), conditionals, `.map` callbacks (incl. destructured +
 * signal-shadowing params), nested JSX (attrs + children at depth), event
 * handlers with signal bodies, parenthesized/template/signed-literal attrs,
 * duplicate attrs, spreads, fragments, and components — each seed is run
 * through BOTH backends in BOTH modes (client + SSR) and must be
 * byte-identical AND parse clean.
 *
 * This is the gate that would have caught the 2026-07 auto-call bug family
 * (fuzz-found, runtime-proven, all shipped on the native backend):
 *   - `onClick={() => s.set(s + 1)}` — the canonical counter — emitted
 *     `s.set(s + 1)` (adds the signal FUNCTION) because auto-call never
 *     descended into handler bodies on Rust;
 *   - `{cond() ? <span id={`v${sig}`}> : null}` stringified the signal's
 *     SOURCE CODE into the DOM attribute;
 *   - `title={sig ? "a" : "b"}` inside `.map` was permanently stuck (the
 *     bare signal function is always truthy) in BOTH backends;
 *   - `tabIndex={-1}` / `title={1+2}` / `id={("x")}` attrs were silently
 *     DROPPED by the native backend's static-attr catch-all.
 *
 * Deterministic (mulberry32 PRNG, fixed seed range) — a failure prints its
 * seed; reproduce with the same seed in scripts or a debugger.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformJSX_JS } from '../jsx'

type NativeTransform = (
  code: string,
  filename: string,
  ssr: boolean,
  known: string[] | null,
  reactivityLens?: boolean,
  collapse?: unknown,
  ssrTemplate?: boolean,
  templatizeComponentChildren?: boolean,
) => { code: string; mapMappings?: string | null }

let nativeTransform: NativeTransform | null = null

try {
  // A napi `.node` addon cannot be loaded through `await import()`, so this
  // is the legitimate `createRequire` case: the CJS-only globals are not
  // defined in a real-Node ESM run (bun defines them, which is why a
  // bun-run suite never caught it).
  const requireAddon = createRequire(import.meta.url)
  const here = dirname(fileURLToPath(import.meta.url))
  const native = requireAddon(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
    transformJsx: NativeTransform
  }
  nativeTransform = native.transformJsx
} catch {
  // Native parity skips; JavaScript grammar and live-option checks still run.
}

const describeNative = nativeTransform ? describe : describe.skip

// ─── Deterministic PRNG ─────────────────────────────────────────────────────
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

// ─── Grammar ────────────────────────────────────────────────────────────────
interface Ctx {
  rnd: () => number
  signals: string[]
  props: boolean
  depth: number
  idc: { n: number }
  /** In-file JSX-returning helper names (PZ-02 — `{helper(expr)}` mounts). */
  helpers: string[]
  /**
   * A PROP-DERIVED non-stateful const (`const ph = mk(props.x)`) is in scope.
   * Its use sites are drawn from a SECOND PRNG (`rnd2`) so the existing
   * grammar's draw sequence for every seed that does not take the branch is
   * unchanged.
   */
  pd: boolean
  rnd2: () => number
  /**
   * A THIRD, independent PRNG stream for the widening forms (assignment /
   * update handler bodies, wrapper shapes). Drawing them from `rnd`/`rnd2`
   * would shift every existing seed's grammar; a separate stream keeps the
   * original 300-seed corpus byte-for-byte the same shape it was.
   */
  rnd3: () => number
  /**
   * A FOURTH independent stream for the nested-function × element-path arm: a
   * bare signal inside a handler / ref / render-prop / function child on a
   * component, a childless or void element, a spread-carrying element. Both
   * backends once AGREED on leaving those bare everywhere but template
   * elements, so the byte-equality gate alone could not see it; drawing from
   * its own stream keeps every earlier draw sequence unchanged.
   */
  rnd4: () => number
  /**
   * A FIFTH independent stream for the prop-derived INITIALIZER arm: a const
   * `pq` whose initializer reads props and may hold a stateful factory, `new`
   * or a write ANYWHERE in it (never inlinable — inlining would mint fresh
   * state per read) or only pure reads (inlined), used on every element path,
   * handlers and function children included. Its own stream keeps every
   * earlier draw sequence unchanged.
   */
  rnd5: () => number
  pq: boolean
  /**
   * A SIXTH independent stream for signal-method REFERENCES (#4356): `sig.set`
   * / `sig?.update` / `(sig.trigger as any)` handed to a `ref`, handler or
   * component prop, or to a callee inside a nested function. Each must be
   * bound to its signal (`sig.set.bind(sig)`); both backends once left it
   * detached. Its own stream keeps every earlier draw sequence unchanged.
   */
  rnd6: () => number
  /**
   * A SEVENTH independent stream for FIXED (non-reactive) children in placeholder
   * positions (#4385 D): the SSR emit brackets them only where the client
   * templates the element, so the arm crosses child kind × position × the
   * template decision. Its own stream keeps every earlier draw unchanged.
   */
  rnd7: () => number
  /**
   * An EIGHTH independent stream for the ASYNC arm (#5006): `App` is async and
   * `await` sits in attribute values, children, component props, spreads,
   * ternaries beside a signal read, template literals and fused text, plus an
   * `await` inside a nested async function (which keeps its own wrapping). An
   * awaited expression is a value evaluated once, so no accessor may hold it.
   * Its own stream keeps every earlier draw unchanged for non-async seeds.
   */
  rnd8: () => number
  aw: boolean
  /**
   * A NINTH independent stream for the compiled conditional (`_cond`): every
   * test shape (direct signal, member call with a receiver, computed /
   * negated / compared tests, a method reference, `&&`, the arrow form) and
   * every arm encoding (static HTML, literal, fragment, component, an element
   * with bindings, raw-text / void-with-children / property-only-attribute
   * elements the template path refuses). Drawn only inside the existing
   * conditional arm, after its own draws, so earlier seeds keep their trees.
   */
  rnd9: () => number
  /**
   * A TWELFTH independent stream for element spreads (#5405): a live spread
   * (a call, an object holding a read, JSX inside), a getter-only one, several
   * of them, and what stands before and after them: a name written again, a
   * `key`, a `ref`, a handler, a `style`. Inserted at a drawn PLACE, because the
   * place decides template, `_wrapSpread` or `_liveSpread`. Its own stream keeps
   * every earlier draw sequence unchanged. (The tenth, the eleventh and the
   * later ones, `rnd10`, `rnd11` and `rnd13` to `rnd15`, are local to `genComponent`.)
   */
  rnd12: () => number
}

const SPREADS = [
  '{...make()}',
  '{...rest}',
  '{...rest.a}',
  '{..._wrapSpread(rest, 1)}',
  '{...(make() as any)}',
  '{...(ext.on ? make() : null)}',
  '{...{ ...rest, ...make() }}',
  '{...make(<b>{ext.x()}</b>)}',
  '{...{ icon: <i title={ext.t()} />, title: ext.t() }}',
]
const BESIDE_SPREADS = [
  'title="own"',
  'title={ext.t()}',
  'id="a"',
  'class="k"',
  'style="color: red"',
  'style={ext.s()}',
  'key="k"',
  'key={ext.k}',
  'ref={ext.r}',
  'onClick={() => ext.go()}',
  'onClick={ext.once(ext.go)}',
  'disabled',
]

/** One or two spreads and up to two attributes, each put at a drawn place. */
function insertSpreads(c: Ctx, parts: string[]): void {
  const put = (part: string) => parts.splice(Math.floor(c.rnd12() * (parts.length + 1)), 0, part)
  put(pick(c.rnd12, SPREADS))
  if (c.rnd12() < 0.3) put(pick(c.rnd12, SPREADS))
  for (let i = Math.floor(c.rnd12() * 3); i > 0; i--) put(pick(c.rnd12, BESIDE_SPREADS))
  // An element with a live spread is left on the plain path when an `await` holds it up.
  if (c.aw && c.rnd12() < 0.4) put('{...(await aw(20))}')
}

/** An `await` in an attribute position (`App` is async when drawn). */
function genAwaitAttr(c: Ctx): string {
  const s = c.signals.length ? pick(c.rnd8, c.signals) : 'ext'
  return pick(c.rnd8, [
    `title={await aw(1)}`,
    `class={${s}() ? await aw(2) : "c"}`,
    'data-x={`v${await aw(3)}`}',
    `style={{ color: await aw(4) }}`,
    `{...(await aw(5))}`,
    `onClick={async () => { await aw(6) }}`,
    `data-y={(async () => await aw(7))()}`,
    `title={(await aw(9)) as string}`,
    `data-z={${s} + (await aw(10))}`,
  ])
}

/** An `await` in a child position. */
function genAwaitChild(c: Ctx): string {
  const s = c.signals.length ? pick(c.rnd8, c.signals) : 'ext'
  return pick(c.rnd8, [
    `{await aw(11)}`,
    `{${s}() ? await aw(12) : <b>x</b>}`,
    `{(await aw(13)).map((r) => <li>{r}</li>)}`,
    `<Comp1 v={await aw(14)} w={${s}} />`,
    `<Comp2>{await aw(15)}</Comp2>`,
    `<p>a {${s}} b {await aw(16)}</p>`,
    `<span>{(await aw(17))!}</span>`,
    `<Comp0 render={async () => <b>{await aw(18)}</b>} />`,
    `<li key={await aw(19)}>k</li>`,
  ])
}

/** A fixed child the client template lowers to a `<!>` placeholder when it is
 *  not its element's sole child. Free identifiers are static to both backends. */
function genFixedChild(c: Ctx): string {
  return pick(c.rnd7, [
    '{fixC ? <b>{fixV}</b> : null}',
    '{fixC && <i>x</i>}',
    '{fixV}',
    '{fixV as never}',
    '{(<u>u</u>) as never}',
    '<>{fixV}</>',
    'a{fixC ? <b /> : null}b',
    '{children}',
    '{row.label}',
    `<For each={fixList} by={(r) => r.id}>{(r) => <li><b />{r.name}<i /></li>}</For>`,
  ])
}

/** A signal method passed by reference — bound by the auto-call pass. */
function genMethodRef(c: Ctx): string {
  const s = pick(c.rnd6, c.signals)
  const m = pick(c.rnd6, ['set', 'update', 'trigger', 'peek', 'subscribe'])
  return pick(c.rnd6, [
    `${s}.${m}`,
    `${s}?.${m}`,
    `(${s}.${m} as never)`,
    `(${s}).${m}`,
    `${s}!.${m}`,
    `() => [1].forEach(${s}.${m})`,
    `() => use(${s}.${m}, ${s})`,
  ])
}

/** Functions holding a bare signal — value reads, identity uses, shadowing. */
function genNestedFn(c: Ctx): string {
  const s = pick(c.rnd4, c.signals)
  return pick(c.rnd4, [
    `() => ${s}.set(${s} + 1)`,
    `function () { ${s}.set(${s} + 1) }`,
    `async () => { await 0; ${s}.set(${s} + 1) }`,
    `() => [1].forEach(() => ${s}.set(${s} + 1))`,
    `(e) => use(${s}, e)`,
    `() => use({ ${s} })`,
    `() => [${s}, 1]`,
    `() => { return ${s} }`,
    `(${s}) => use(${s} + 1)`,
    `() => ${s}.set`,
    `() => <i title={${s} + 1}>{${s}}</i>`,
    // A component prop in JSX a function builds (#4797): walked, `_rp`-wrapped.
    `() => <Show when={${s}}><b>x</b></Show>`,
    `(k) => <For each={${s}} by={(x) => x}>{(x) => <li title={k}>{x}</li>}</For>`,
    // JSX built in a handler: a bare signal prop stays bare, a call stays a call.
    `() => show(<D v={${s}} w={${s}()}>{${s}}</D>)`,
  ])
}

/** A function in JSX-CHILD position (render callback, IIFE, nested handler). */
function genNestedFnChild(c: Ctx): string {
  const s = pick(c.rnd4, c.signals)
  return pick(c.rnd4, [
    `{() => ${s} + 1}`,
    `{(() => ${s} + 1)()}`,
    `{function () { return ${s} }}`,
    `{() => <b onClick={() => ${s}.set(${s} + 1)}>x</b>}`,
    `{(r) => <li>{r}{${s}}</li>}`,
  ])
}

/**
 * The POSITION grammar of a prop-derived const `ph` — every place a read of it
 * must be inlined to its live-prop initializer (the reactivity mechanism),
 * because a bare reference captures the setup-time value. The fast-path
 * binders (`_bindText` / `_bindDirect` member-receiver forms), the
 * expression-kind gate (`new`, tagged template, TS wrappers, nested JSX) and
 * the plain-slice path are separate code in the native backend; this list is
 * what polices that they agree with the JS oracle.
 */
const PD_EXPRS = [
  'ph.m()', // member-call receiver (the `_bindText(ph.m, node, undefined, ph)` fast path)
  'ph.a.b()', // depth-2 member call (thunk form)
  'ph.m', // member read
  'ph?.m()', // optional-chaining receiver
  'ph.m(ph)', // receiver and argument
  'ph()', // callee
  'mk2(ph)', // call argument
  'ph + 1', // binary operand
  '[ph.m()]', // array element
  '({ k: ph.m() })', // object value
  'tag`x${ph}`', // tagged-template substitution
  'new ph.C()', // `new` callee
  'new C(ph)', // `new` argument
  '(ph as never).m()', // TS wrapper
  'ph!.m()', // non-null wrapper
  '`a${ph.m()}`', // template literal
  'cnd && <b>{ph.m()}</b>', // JSX nested in an expression, child position
  '<b title={ph.m()} />', // JSX nested in an expression, attr position
]

/**
 * Initializers for the prop-derived const `pq`: a factory / `new` / write at
 * every depth and operand position (not inlined), the inlinable controls
 * (pure reads, an unknown call, a function that is only created), and the
 * expression kinds the native gate once enumerated past (tagged template,
 * sequence, spread argument).
 */
const PQ_INITS = [
  'props.shared ?? signal(0)',
  'props.shared || computed(() => 1)',
  'props.x ? signal(1) : props.y',
  'mk(props.x, signal(0))',
  '{ v: props.x, s: signal(0) }',
  '[props.x, createStore({})]',
  '`${props.x}${useId()}`',
  'props.m ?? new Map()',
  'new Date(props.x)',
  'new AbortController(props.x)',
  'new Intl.NumberFormat(props.x)',
  'mk(mk2(props.x, useX()))',
  'props.o?.useThing()',
  'Array.from({ length: props.x }, () => signal(0))',
  '(() => signal(props.x))()',
  'props.x++',
  '(props.x as any) ?? effect(() => {})',
  'class { v = props.x }',
  'props.x',
  'props.x + "-q"',
  'mk(props.x)',
  '() => signal(props.x)',
  '{ on: () => signal(0), v: props.x }',
  'tag`${props.x}`',
  '(0, props.x)',
  'mk(...props.items)',
  // Hygiene: the inlined text mentions `tag`, which some use sites re-bind.
  'props.x + tag',
  '(y) => props.f(y, tag)',
  // JSX-bearing initializers (#4300): never inlined on any path. Native once
  // kept only a directly-JSX one under SSR and inlined the rest.
  '<i class={props.x}>j</i>',
  'props.x ? <b>t</b> : <i>u</i>',
  'props.x && <b>{props.y}</b>',
  'props.items.map((x) => <li>{x}</li>)',
  '() => <b>{props.x}</b>',
  '[<b>{props.x}</b>, props.y]',
  '<><b title={props.x}>f</b></>',
]

/** Use sites of `pq` on every element path. */
function genPqSite(c: Ctx): string {
  return pick(c.rnd5, [
    '<p>{pq}</p>',
    '<p title={pq}>x</p>',
    '<Comp9 v={pq} />',
    '<Comp9>{pq}</Comp9>',
    '<button onClick={() => use(pq)}>x</button>',
    '<Comp9 onClick={() => use(pq)} />',
    '<i onClick={() => use(pq)} />',
    '<b {...rest} onClick={() => use(pq)}>x</b>',
    '<b ref={(el) => use(el, pq)}>x</b>',
    '<Comp9 render={() => use(pq)} />',
    '<Comp9>{() => use(pq)}</Comp9>',
    '<Comp9>{(r) => <b>{r}{pq}</b>}</Comp9>',
    '<Comp9>{() => [1].map((i) => use(i, pq))}</Comp9>',
    '<Comp9>{(pq) => use(pq)}</Comp9>',
    '<Comp9 data={{ pq }} />',
    // A binding of a name `pq`'s inlined text mentions (`tag`) between the
    // declaration and the use: inlining there would capture it.
    '<ul>{[1].map((tag) => <li title={pq} onClick={() => use(pq, tag)}>x</li>)}</ul>',
    '<Comp9>{(tag) => use(pq, tag)}</Comp9>',
    '<Comp9 render={(tag) => <b>{pq}</b>} />',
    '<Comp9 render={() => <Comp9 v={pq} />} />',
    '<button onClick={() => use(<Comp9 v={pq} />)}>x</button>',
    '<p>{[1].map((props) => use(pq, props))}</p>',
  ])
}

const pick = <T,>(rnd: () => number, arr: T[]): T => arr[Math.floor(rnd() * arr.length)]!
const TAGS = ['div', 'span', 'ul', 'li', 'section', 'p', 'h1', 'button', 'main', 'a', 'b', 'i']
const VOIDS = ['input', 'br', 'hr', 'img']
const EVENTS = ['onClick', 'onInput', 'onKeyDown', 'onFocusIn']

function genExpr(c: Ctx): string {
  const r = c.rnd()
  if (c.signals.length && r < 0.25) {
    const s = pick(c.rnd, c.signals)
    return c.rnd() < 0.5 ? `${s}()` : s // called vs bare (auto-call path)
  }
  if (c.props && r < 0.4) return `props.${pick(c.rnd, ['x', 'title', 'items', 'label'])}`
  if (r < 0.5) return `"${'t' + Math.floor(c.rnd() * 100)}"`
  if (r < 0.6) return `${Math.floor(c.rnd() * 1000)}`
  if (r < 0.7) return `${genExpr(c)} ? ${genExpr(c)} : ${genExpr(c)}`
  if (r < 0.78) return `${genExpr(c)} + ${genExpr(c)}`
  if (r < 0.86) return '`v${' + genExpr(c) + '}`'
  if (r < 0.93) return `(${genExpr(c)})`

  return `-${Math.floor(c.rnd() * 50)}`
}

function genAttrs(c: Ctx): string {
  const parts: string[] = []
  const n = Math.floor(c.rnd() * 4)
  for (let i = 0; i < n; i++) {
    if (c.pd && c.rnd2() < 0.1) {
      const e = PD_EXPRS[Math.floor(c.rnd2() * PD_EXPRS.length)]!
      const name = pick(c.rnd2, ['class', 'title', 'id', 'data-x'])
      parts.push(`${name}={${c.rnd2() < 0.3 ? `() => ${e}` : e}}`)
      continue
    }
    const r = c.rnd()
    if (r < 0.22) parts.push(`class="${'c' + Math.floor(c.rnd() * 10)}"`)
    else if (r < 0.32) parts.push(`class={${genExpr(c)}}`)
    else if (r < 0.42) parts.push(`id={${genExpr(c)}}`)
    else if (r < 0.54) {
      // Assignment / update TARGET forms (backend-parity #4) — a signal in a
      // write position, a member target indexed by a signal, a destructuring
      // target. Gated on rnd3 so the `.set(...)` draw sequence is unchanged.
      const altEvent = c.signals.length && c.rnd3() < 0.4 ? pick(c.rnd3, EVENTS) : null
      if (altEvent) {
        const sig = pick(c.rnd3, c.signals)
        const alt = pick(c.rnd3, [
          `{ ext[${sig}] = 1 }`,
          `${sig}++`,
          `{ ${sig} = ${sig} + 1 }`,
          `${sig}.value++`,
          `{ [${sig}] = ext }`,
          `{ for (${sig} of ext) {} }`,
        ])
        parts.push(`${altEvent}={() => ${alt}}`)
      } else {
        parts.push(
          `${pick(c.rnd, EVENTS)}={() => ${
            c.signals.length
              ? `${pick(c.rnd, c.signals)}.set(${c.rnd() < 0.5 && c.signals.length ? pick(c.rnd, c.signals) + ' + 1' : '1'})`
              : 'void 0'
          }}`,
        )
      }
    }
    else if (r < 0.6 && c.props) parts.push(`{...props}`)
    else if (r < 0.68) parts.push(`data-x={${genExpr(c)}}`)
    else if (r < 0.74) parts.push(`style={{ color: ${genExpr(c)} }}`)
    else if (r < 0.8) parts.push('id={`x`}')
    else if (r < 0.84) parts.push(`tabIndex={-1}`)
    // PZ-05: cast-wrapped attr values must classify identically to bare ones.
    else if (r < 0.9) parts.push(`title={(${genExpr(c)}) as string}`)
    else parts.push(`title="${'t' + Math.floor(c.rnd() * 10)}"`)
  }
  if (c.signals.length && c.rnd6() < 0.2) {
    parts.push(`${pick(c.rnd6, ['ref', 'onClick', 'onInput', 'onPick'])}={${genMethodRef(c)}}`)
  }
  if (c.signals.length && c.rnd4() < 0.3) {
    parts.push(`${pick(c.rnd4, [...EVENTS, 'ref', 'render', 'data-fn'])}={${genNestedFn(c)}}`)
  }
  // A spread whose object carries a JSX-building function (#4797): handler
  // keys follow the handler rule, every other key the render-prop rule.
  // Property shapes: keyed, shorthand (never auto-called), method, computed key,
  // nested spread.
  if (c.signals.length && c.rnd4() < 0.15) {
    const s = pick(c.rnd4, c.signals)
    const key = pick(c.rnd4, ['onClick', 'ref', 'render', 'title'])
    const fn = genNestedFn(c)
    parts.push(
      pick(c.rnd4, [
        `{...{ ${key}: ${fn} }}`,
        `{...{ ${s}, ${key}: ${fn} }}`,
        `{...{ ${key}() { return <b>{${s}}</b> } }}`,
        `{...{ [${s} ? 'a' : 'b']: ${fn}, ${s} }}`,
        `{...{ ...rest, ${key}: ${fn} }}`,
      ]),
    )
  }
  // A spread object with no JSX, on whatever element this is (DOM spreads
  // compile by one rule on the template and h() paths): a handler, a bare and
  // a derived signal property, a shorthand.
  if (c.signals.length && c.rnd4() < 0.15) {
    const s = pick(c.rnd4, c.signals)
    parts.push(
      pick(c.rnd4, [
        `{...{ onClick: () => ${s}.set(${s} + 1) }}`,
        `{...{ title: ${s}, n: ${s} + 1 }}`,
        `{...{ ${s} }}`,
        `{...({ title: ${s} })}`,
      ]),
    )
  }
  if (c.aw && c.rnd8() < 0.3) parts.push(genAwaitAttr(c))
  if (c.rnd12() < 0.12) insertSpreads(c, parts)

  return parts.length ? ' ' + parts.join(' ') : ''
}

function genChild(c: Ctx): string {
  if (c.aw && c.rnd8() < 0.2) return genAwaitChild(c)
  // The `_cond` arm on its own stream (`rnd9`), so the shapes reach the emit
  // on a real share of seeds.
  if (c.signals.length && c.depth < 3 && c.rnd9() < 0.12) {
    return genCondChild(c, pick(c.rnd9, c.signals), genElement({ ...c, depth: c.depth + 1 }))
  }
  if (c.rnd7() < 0.12) return genFixedChild(c)
  if (c.pd && c.rnd2() < 0.12) {
    const e = PD_EXPRS[Math.floor(c.rnd2() * PD_EXPRS.length)]!
    return c.rnd2() < 0.3 ? `{() => ${e}}` : `{${e}}`
  }
  const r = c.rnd()
  if (c.depth > 4 || r < 0.3) {
    const rr = c.rnd()
    if (rr < 0.4) return `text${Math.floor(c.rnd() * 100)}`
    // PZ-05: TS type-only layers + parens are value-transparent at the child
    // classification seam — cast/paren-wrapped children must classify (and
    // emit) identically to the bare form on BOTH backends.
    if (rr < 0.5) return `{(${genExpr(c)}) as never}`
    if (rr < 0.56) return `{(${genExpr(c)})!}`
    if (rr < 0.62) return `{(() => ${genExpr(c)}) as never}`
    // PZ-02: in-file JSX-returning helper calls mount via _mountSlot.
    if (rr < 0.74 && c.helpers.length) {
      const h = pick(c.rnd, c.helpers)
      const call = `${h}(${genExpr(c)})`
      return c.rnd() < 0.5 ? `{${call}}` : `{() => ${call}}`
    }

    return `{${genExpr(c)}}`
  }
  if (r < 0.4 && c.signals.length) {
    const s = pick(c.rnd, c.signals)
    const el = genElement({ ...c, depth: c.depth + 1 })
    if (c.rnd9() < 0.5) return `{${s}() ? ${el} : null}`
    return genCondChild(c, s, el)
  }
  if (r < 0.5) {
    const param =
      c.rnd() < 0.3 && c.signals.length ? pick(c.rnd, c.signals) : c.rnd() < 0.5 ? 'it' : '{ id }'
    const body =
      param === '{ id }' ? '<li>{id}</li>' : `<li>{${param === 'it' ? 'it' : param + '()'}}</li>`

    return `{[1,2,3].map((${param}) => ${body})}`
  }
  if (r < 0.55) return `{<><span>a</span><span>b</span></>}`
  // `templatizeComponentChildren`: a BARE fragment child. The absorb scan has
  // to mirror `flattenChildren`'s fragment recursion at any depth, and a hole
  // can sit under one — so the emitter and the re-walk
  // lookup have to agree about fragment transparency.
  if (r < 0.58) return `<>${genComponentChild(c)}${c.rnd() < 0.5 ? genChild(c) : ''}</>`
  if (r < 0.62) return `<><>${genComponentChild(c)}</></>`

  return genElement({ ...c, depth: c.depth + 1 })
}

/** The `_cond` shapes (see `Ctx.rnd9`): one test form, two arm encodings, one operator form. */
function genCondChild(c: Ctx, s: string, el: string): string {
  const q = c.rnd9
  const test = pick(q, [
    `${s}()`,
    `!${s}()`,
    `${s}() > 1`,
    `${s}`,
    `row.done()`,
    `row.data.done()`,
    `${s}.set`,
    `${s}?.set`,
    `props.on`,
    `cfg.on`,
  ])
  const arm = (): string =>
    pick(q, [
      el,
      '<em class="s">static</em>',
      '<b>{text}</b>',
      'null',
      'undefined',
      'false',
      '"str"',
      '7',
      '<>a<b /></>',
      `<Comp1 v={${s}()} />`,
      '<input value="x" />',
      '<style>a &amp; b</style>',
      '<p><br>x</br>y</p>',
      '<textarea defaultValue="dv"></textarea>',
      `<i onClick={mk(${s}())}>h</i>`,
      `<Comp2 icon={<i onClick={mk(${s}())} />} />`,
      `<i>{...props.kids}</i>`,
      // review 3 of #5041: update / class expressions and member reads decide
      // `_cond` vs `_mountSlot` identically in both backends
      '<b title={x++}>u</b>',
      '<b title={class { static { v() } }}>c</b>',
      '<b title={store.label}>m</b>',
      "<b title={'$' + p}>o</b>",
      '<ui.Panel />',
    ])
  const form = q()
  if (form < 0.3) return `{${test} && ${arm()}}`
  // Not in an async seed: an arm holding `await` cannot sit in a plain arrow.
  if (form < 0.5 && !c.aw) return `{() => (${test} ? ${arm()} : ${arm()})}`
  if (form < 0.55) return `{${test} || ${arm()}}`

  return `{${test} ? ${arm()} : ${arm()}}`
}

/**
 * A COMPONENT in JSX-child position — the shape
 * `templatizeComponentChildren` absorbs. Covers the four spellings its gate
 * discriminates: self-closing (the deep-tree shape), with children, and both
 * again under a MEMBER tag (`<Ns.Comp/>`), which `jsxTagName` reports as `''`
 * and an uppercase test would misread as a DOM element.
 */
function genComponentChild(c: Ctx): string {
  const out = genComponentChildBase(c)
  // Nested-function arm: a component whose child is a function (render
  // callback, IIFE, nested handler) — appended as a sibling so the base draw
  // sequence is untouched.
  if (c.signals.length && c.rnd4() < 0.25) return `<>${out}<Comp9>${genNestedFnChild(c)}</Comp9></>`
  return out
}

function genComponentChildBase(c: Ctx): string {
  const r = c.rnd()
  const n = c.idc.n++ % 3
  if (r < 0.4) return `<Comp${n}${genAttrs(c)} />`
  if (r < 0.6) return `<Comp${n}${genAttrs(c)}>{${genExpr(c)}}</Comp${n}>`
  if (r < 0.75) return `<Ns.Comp${n}${genAttrs(c)} />`
  if (r < 0.85) return `<Ns.Comp${n}${genAttrs(c)}>{${genExpr(c)}}</Ns.Comp${n}>`
  // A component whose own child is an ELEMENT — exercises the preserved hole
  // being re-walked (the child must still get its own `_tpl`).
  return `<Comp${n}${genAttrs(c)}><span>{${genExpr(c)}}</span></Comp${n}>`
}

function genElement(c: Ctx): string {
  const r = c.rnd()
  if (r < 0.08) return `<${pick(c.rnd, VOIDS)}${genAttrs(c)} />`
  if (r < 0.16)
    return `<Comp${c.idc.n++ % 3}${genAttrs(c)}>{${genExpr(c)}}</Comp${(c.idc.n - 1) % 3}>`
  // Component children of a DOM element — one, two or three in a row, which is
  // what discriminates the APPEND form (`_mountChild`, no placeholder) from the
  // MIXED form (`_mountSlot` + `<!>`) and pins multi-hole source ordering.
  if (r < 0.24 && c.depth <= 4) {
    const tag0 = pick(c.rnd, TAGS)
    const k = 1 + Math.floor(c.rnd() * 3)
    const kids: string[] = []
    for (let i = 0; i < k; i++) kids.push(genComponentChild({ ...c, depth: c.depth + 1 }))
    // Interleave static content half the time so `useMixed` fires.
    if (c.rnd() < 0.5) kids.splice(Math.floor(c.rnd() * (kids.length + 1)), 0, genChild(c))

    return `<${tag0}${genAttrs(c)}>${kids.join('')}</${tag0}>`
  }
  const tag = pick(c.rnd, TAGS)
  const nChildren = 1 + Math.floor(c.rnd() * 3)
  const children: string[] = []
  for (let i = 0; i < nChildren; i++) children.push(genChild(c))

  return `<${tag}${genAttrs(c)}>${children.join('')}</${tag}>`
}

/** Re-shape a generated `function App(…) { … }` into a container form. */
function wrapAppLines(app: string[], wrap: number, hasProps: boolean, isAsync = false): string[] {
  const inner = app.slice(1, -1)
  const close = app[app.length - 1]!
  const params = hasProps ? 'props' : ''
  const a = isAsync ? 'async ' : ''
  switch (wrap) {
    case 1:
      return [`const App = ${a}(${params}) => {`, ...inner, close]
    case 2:
      return [`const holder = {`, `  App: ${a}(${params}) => {`, ...inner, `  },`, `}`, `const App = holder.App`]
    case 3:
      return [`const W = (C) => ${a}(${params}) => {`, ...inner, close, `const App = W(null)`]
    case 4:
      return hasProps ? [`const App = ${a}(props = {}) => {`, ...inner, close] : app
    default:
      return app
  }
}

/** The async arm's stream; its first draw decides whether `App` is async. */
const asyncStream = (seed: number) => mulberry32((seed ^ 0x3c6ef372) >>> 0)
const ASYNC_RATE = 0.3
const isAsyncSeed = (seed: number) => asyncStream(seed)() < ASYNC_RATE

/** What decides whether a module gets `trackInputLimits()`; the order counts too. */
const LIMIT_ATTRS = [
  'value={v()}', 'defaultValue="5"', 'type="range"', 'type={`RANGE`}', 'type="text"', 'type={t()}', "type={on() ? 'text' : ('password')}",
  "type={on() ? 'text' : 'range'}", 'type', 'max={9}', 'max={9n}', 'min={-(9 as number)}', 'min={(m)}', 'step="any"', '{...rest}', 'title={v()}',
]

const CLASS_SITES = [
  'export class K { #p = 1; r() { return <div>{on() ? <b title={this.#p}>x</b> : null}</div> } }',
  'export class K { static s = <i title={k}>s</i>; static { this.t = <b title={class { static { v() } }}>t</b> } }',
  'const KC = class { #q() {} r(on) { return <div>{on() && <i title={x++}>{k}</i>}</div> } }',
  'class KD { p = <p title={k}>{k ? <b>a</b> : null}</p> }',
]

/**
 * Containers the Rust walk used to skip (it listed the kinds it entered; the
 * JS walk descends everywhere): parameter and binding-pattern defaults, TS
 * namespaces, decorators, `extends`, `accessor` fields, TS parameter
 * properties, computed keys. And a spread child, which is no direct child of the
 * element around it. Each `@J@` gets its own generated element.
 */
const CONTAINER_SITES = [
  'const Card = ({ icon = @J@ }) => <section>{icon}</section>',
  'export function Pick(a = @J@, { b = @J@ } = {}) { return [a, b] }',
  'namespace NS { export const V = () => @J@ }',
  '@dec(@J@) class DK { @dec(@J@) m() {} accessor el = @J@ }',
  'class EK extends mk(@J@) { constructor(public a = @J@) { super() } }',
  'for (const { q = @J@ } of xs) g(q)',
  'try { g() } catch ({ m = @J@ }) { g(m) }',
  'const { ca = @J@, cb: [cc = @J@] } = o',
  'let la; ({ la = @J@ } = o)',
  'const o2 = { [g(@J@)]: 1, m(a = @J@) { return a } }',
  'xs.map((x = @J@) => x)',
  'const SA = () => <b>t{...[@J@, @J@]}</b>',
  'const SC = () => <Comp1>{...(on() ? [@J@] : @J@)}</Comp1>',
  'const SF = () => <>{...g({ a: @J@ })}</>',
]

/** A container site, every element drawn from `r` alone (other streams untouched). */
function genContainerSite(c: Ctx, r: () => number): string {
  const sub: Ctx = {
    ...c,
    rnd: r, rnd2: r, rnd3: r, rnd4: r, rnd5: r, rnd6: r, rnd7: r, rnd8: r, rnd9: r, rnd12: r,
    signals: ['ms'], props: false, pd: false, pq: false, aw: false, helpers: [], depth: 0,
  }
  return `const ms = signal(1)\n${pick(r, CONTAINER_SITES).replace(/@J@/g, () => genElement(sub))}`
}

/**
 * An element used as a VALUE is built where it is mounted (#5433). The arm crosses
 * the place of the element, what it holds, and how a name it reads is written around
 * it: they decide whether a value is taken where the JSX stands (`((__v0) => …)(n)`)
 * or read when the element is built.
 */
const VALUE_SITES = [
  'const el = @J@\n  @W@\n  return <main>{el}</main>',
  'const el = @J@\n  @W@\n  return el',
  'let el\n  if (k) el = @J@\n  @W@\n  return <main>{el}<b>{n}</b></main>',
  'const els = [@J@, @J@]\n  @W@\n  return <main>{els}</main>',
  'const both = k ? @J@ : @J@\n  @W@\n  return <main>{both}</main>',
  'const el = <main>{@J@}<Comp9 icon={@J@}>{@J@}</Comp9></main>\n  @W@\n  return el',
  'const out = []\n  for (const i of k) { out.push(@J@); @W@ }\n  return <main>{out}</main>',
  'const cell = (n) => { const el = @J@; @W@; return el }\n  return <main>{cell(1)}{k.map(cell)}</main>',
  '@W@\n  return <Show when={() => vs()} fallback={@J@}>{@J@}</Show>',
  'const rows = k.map((i) => { @W@; m += i; return @J@ })\n  return <main>{rows}</main>',
]

const VALUE_ELEMENTS = [
  '<p>{n}</p>',
  '<p title={n}>{n} of {m}</p>',
  '<p class={vs() ? "a" : n}>{vs()}{n}</p>',
  '<p>{g(n)}<Comp9 v={n}>{n}</Comp9></p>',
  '<ul>{k.map((n) => <li key={n}>{n}{m}</li>)}</ul>',
  '<p onClick={() => use(n)} ref={(el) => use(el, n)}>{vs() ? <b>{n}</b> : <i>{m}</i>}</p>',
  '<p {...o} title={n}><i>{n}</i></p>',
  '<Comp9 v={n}>{n}</Comp9>',
  '<><b>{n}</b><i>{m}</i></>',
  '<p>static</p>',
  '<li key={n}>{n}. {m}</li>',
  '<Comp9><p title={n}>{n}{o.a}<Comp9 v={m} pick={() => n} /></p><b>{m}</b></Comp9>',
]

const VALUE_WRITES = ['', '', 'n = 2', 'n++', 'n!--', ';(n as any) += 1', ';[n, m] = [m, n]', ';({ n } = o)', 'use(() => { n = 3 })', '{ let n = 9; n++ }', 'var n']

/** A value site, every draw from `r` alone (other streams untouched). */
function genValueSite(c: Ctx, r: () => number): string {
  const sub: Ctx = {
    ...c,
    rnd: r, rnd2: r, rnd3: r, rnd4: r, rnd5: r, rnd6: r, rnd7: r, rnd8: r, rnd9: r,
    signals: ['vs'], props: false, pd: false, pq: false, aw: false, helpers: [], depth: 0,
  }
  const site = pick(r, VALUE_SITES)
    .replace(/@J@/g, () => (r() < 0.7 ? pick(r, VALUE_ELEMENTS) : genElement(sub)))
    .replace(/@W@/g, () => pick(r, VALUE_WRITES))
  const declare = site.includes('var n') ? 'var n = 1, m = props.m' : pick(r, ['let n = 1, m = props.m', 'let n = props.n; let m = 0', 'let n = vs(); let m = g(n)'])

  return `const vs = signal(1)\nexport function Late(props) {\n  const { k, o } = props\n  ${declare}\n  ${site}\n}`
}

const PART_ATTRS = ['', '', ' id="a"', ' title={ext.t()}', ' title={ps()}', ' {...{ title: ext.t() }}', ' {...rest.a}', ' {...rest}', ' {...{ id: "x" }}', ' {...props.rest}']
const PART_CHILDREN = ['x', '{k}', '{ext.t()}', '{ps()}', '<i {...rest.a}>z</i>', '<i title={ext.t()}>z</i>', '<Comp9 />', '<Comp9 v={k}>z</Comp9>']
const PART_OTHERS = ['<Comp9 />', '<Comp9 v={ext.t()}>x</Comp9>', 'text', '{/* c */}', '{ext.v}', '{"s"}', '{ps() ? <b>x</b> : null}', '\n  ']

/** One part of a fragment that is a root: an element of a drawn kind, or what can stand beside it. */
function genRootPart(r: () => number, depth: number): string {
  const kind = r()
  if (kind < 0.15) return pick(r, PART_OTHERS)
  if (kind < 0.25 && depth < 2) return genRootParts(r, depth + 1)
  // Some of the tags that HTML shares with SVG, too.
  const tag = pick(r, ['p', 'b', 'a', 'a', 'title', 'g', 'svg'])
  const attr = pick(r, PART_ATTRS)
  if (kind < 0.35) return `<${tag}${attr} />`
  const element = `<${tag}${attr}>${pick(r, PART_CHILDREN)}</${tag}>`

  return kind < 0.45 ? `{${r() < 0.5 ? 'ext.on && ' : ''}${element}}` : element
}

function genRootParts(r: () => number, depth = 0): string {
  return `<>${Array.from({ length: 2 + Math.floor(r() * 4) }, () => genRootPart(r, depth)).join('')}</>`
}

/** A component or a `<For>` row that returns a fragment: what stands in front of a part decides when it is built. */
function genRootFragment(r: () => number): string {
  const parts = genRootParts(r)
  const rows = `<For each={ext.list} by={(k) => k}>{(k) => ${parts}}</For>`
  const body = pick(r, [parts, parts, rows, `<svg>${rows}</svg>`])

  return `const ps = signal(1)\nexport const Parts = (props) => { const { k, rest } = props; return ${body} }`
}

function genComponent(seed: number): string {
  const rnd = mulberry32(seed)
  const nSignals = Math.floor(rnd() * 3)
  const signals = Array.from({ length: nSignals }, (_, i) => `s${i}`)
  const props = rnd() < 0.6
  // PZ-02: sometimes declare module-scope JSX-returning helpers (arrow +
  // function-declaration forms; one conditional string|VNode variant) that
  // genChild then calls as `{helper(expr)}` / `{() => helper(expr)}`.
  const helpers: string[] = []
  const helperLines: string[] = []
  if (rnd() < 0.5) {
    helpers.push('cellA')
    helperLines.push(
      rnd() < 0.5
        ? `const cellA = (v) => <b>{v}</b>`
        : `const cellA = (v) => v ? <b>{v}</b> : "none"`,
    )
    if (rnd() < 0.4) {
      helpers.push('cellB')
      helperLines.push(`function cellB(v) { return <i>{v}</i> }`)
    }
  }
  const rnd2 = mulberry32((seed ^ 0x9e3779b9) >>> 0)
  const pd = props && rnd2() < 0.5
  const rnd3 = mulberry32((seed ^ 0x51ed270b) >>> 0)
  const rnd4 = mulberry32((seed ^ 0x2545f491) >>> 0)
  const rnd5 = mulberry32((seed ^ 0x6c8e9cf5) >>> 0)
  const pq = props && rnd5() < 0.5
  const rnd6 = mulberry32((seed ^ 0x5f3759df) >>> 0)
  const rnd7 = mulberry32((seed ^ 0x7f4a7c15) >>> 0)
  const rnd8 = asyncStream(seed)
  const aw = rnd8() < ASYNC_RATE
  const rnd9 = mulberry32((seed ^ 0x3c6ef372) >>> 0)
  const rnd12 = mulberry32((seed ^ 0xc2b2ae35) >>> 0)
  const c: Ctx = { rnd, signals, props, depth: 0, idc: { n: 0 }, helpers, pd, rnd2, rnd3, rnd4, rnd5, pq, rnd6, rnd7, rnd8, aw, rnd9, rnd12 }
  const lines: string[] = [`import { signal, computed } from "@pyreon/reactivity"`]
  lines.push(...helperLines)
  const body: string[] = []
  for (const s of signals) body.push(`  const ${s} = signal(${Math.floor(rnd() * 10)})`)
  if (props && rnd() < 0.5) body.push(`  const derived = props.x + "-d"`)
  // A prop-derived NON-stateful const (`mk` is neither a hook/factory name nor
  // in the explicit stateful list), so it is inlined at its use sites.
  if (pd) body.push(`  const ph = mk(props.x)`)
  if (pq) body.push(`  const tag = "t"`, `  const pq = ${pick(rnd5, PQ_INITS)}`)
  if (rnd() < 0.3) body.push(`  const el = <b>static</b>`)
  // PZ-02 scope-awareness: occasionally SHADOW a helper with a non-JSX fn —
  // calls inside App must then stay on the reactive-text path (both backends).
  if (helpers.length && rnd() < 0.25) {
    body.push(`  const ${helpers[0]} = (v) => String(v)`)
  }
  // Lexical-scope probe (#3815): a SIBLING function re-using the names App
  // registers as prop-derived / signal / helper — as plain locals, an import,
  // a module const, or free references — placed before OR after App. Neither
  // backend may carry App's registrations into it, and both must agree.
  const sibNames = [...(props ? ['derived'] : []), ...signals.slice(0, 1), ...helpers.slice(0, 1)]
  const sibling: string[] = []
  if (sibNames.length && rnd() < 0.5) {
    // 0 = const, 2 = let, 1/3 = free reference (no declaration at all)
    const form = Math.floor(rnd() * 4)
    sibling.push('function Other() {')
    for (const n of sibNames) {
      if (form === 0) sibling.push(`  const ${n} = "o"`)
      else if (form === 2) sibling.push(`  let ${n} = 1`)
    }
    sibling.push(`  return <p>${sibNames.map((n) => `{${n}}`).join('')}</p>`)
    sibling.push('}')
  }
  const before = rnd() < 0.5
  if (before) lines.push(...sibling)
  const appLines = [
    `${aw ? 'async ' : ''}function App(${props ? 'props' : ''}) {`,
    ...body,
    // The `pq` sites ride in a fragment beside the element only when the arm
    // is drawn, so every other seed's return is byte-for-byte unchanged.
    pq
      ? `  return <>${genElement(c)}${Array.from({ length: 1 + Math.floor(rnd5() * 3) }, () => genPqSite(c)).join('')}</>`
      : `  return ${genElement(c)}`,
    `}`,
  ]
  // Class bodies (review 3 of #5041): Rust did not walk an EXPORTED class or a
  // class expression, so their JSX shipped untransformed; private fields and
  // static blocks ride along. Its own stream, so other seeds are unchanged.
  const rnd10 = mulberry32((seed ^ 0x1b873593) >>> 0)
  if (rnd10() < 0.12) lines.push(pick(rnd10, CLASS_SITES))
  // Container sites: JSX the Rust walk once left raw. Its own stream.
  const rnd11 = mulberry32((seed ^ 0x85ebca6b) >>> 0)
  if (rnd11() < 0.3) lines.push(genContainerSite(c, rnd11))
  // Elements as values (#5433). Its own stream.
  const rnd14 = mulberry32((seed ^ 0xa54ff53a) >>> 0)
  if (rnd14() < 0.4) lines.push(genValueSite(c, rnd14))
  // Fragments that are a root (#5433). Its own stream.
  const rnd15 = mulberry32((seed ^ 0x9216d5d9) >>> 0)
  if (rnd15() < 0.4) lines.push(genRootFragment(rnd15))
  // An `<input>` whose limits can change its value. Its own stream.
  const rnd13 = mulberry32((seed ^ 0xa0761d65) >>> 0)
  if (rnd13() < 0.3) {
    const attrs = Array.from({ length: 1 + Math.floor(rnd13() * 5) }, () => pick(rnd13, LIMIT_ATTRS))
    const input = `<input ${attrs.join(' ')} />`
    lines.push(`const Limits = () => ${rnd13() < 0.5 ? input : `<p>${input}</p>`}`)
  }
  // Wrapper form (backend-parity #1/#2 shapes): the component is the same body
  // in a different container — an arrow, an object-literal property, a
  // higher-order return, or a defaulted props param. Drawn from rnd3 so the
  // default-form seeds stay the original function declaration.
  lines.push(...wrapAppLines(appLines, Math.floor(rnd3() * 5), props, aw))
  if (!before) lines.push(...sibling)

  return lines.join('\n')
}

// ─── The gate ───────────────────────────────────────────────────────────────
// ~1.6s locally at 300; every seed is reproducible by number. Raise for a
// discovery campaign with `PYREON_FUZZ_SEEDS=10000 bunx vitest run …` — the
// committed value is the CI budget, not the number this was proven at. A
// change to the SSR emit shape should be proven far above that budget before
// it ships.
//
// `Math.max(1, …)` is load-bearing: PYREON_FUZZ_SEEDS=0 (or any non-numeric
// value) would otherwise yield a zero-seed run that PASSES having proven
// nothing — a gate that cannot fail is worse than no gate.
const SEEDS = Math.max(1, Number(process.env.PYREON_FUZZ_SEEDS) || 300)

/**
 * Seeds above the budget that were different once, so they always run. 8766: only the native
 * backend looked through a type cast to see that `title={('t32') as string}` never changes.
 */
const FOUND_SEEDS = [8766]

/**
 * Wall-clock budget for the sweep, DERIVED from the seed count rather than
 * fixed. vitest's default is 20s, which the committed 300-seed budget clears in
 * ~1.6s — but the documented discovery command (`PYREON_FUZZ_SEEDS=10000`) does
 * not: past roughly 3,000 seeds the sweep is killed mid-run, so the one command
 * this file tells you to reach for could not finish. A timeout that scales with
 * the work makes the documentation runnable.
 *
 * ~12ms/seed is the measured rate (300 seeds × 4 modes in ~1.6s) rounded up
 * about 2x for a loaded CI runner, plus a flat 20s of headroom so the small
 * committed run keeps exactly the budget it has today. This is a BACKSTOP, not
 * a target: it must EXCEED the work, and it is derived from the same constant
 * the work is, so the two cannot drift (the `ws-relay` lesson).
 */
const SWEEP_TIMEOUT_MS = 20_000 + SEEDS * 25

// Three compilation modes exercised per seed: client (`ssr:false`), SSR h()
// (`ssr:true`), and SSR compile-to-string (`ssr:true, ssrTemplate:true`). The
// third exercises the native `_ssr` emit across the whole grammar — the
// combinatoric oracle for the native-parity landing.
const MODES: {
  label: string
  ssr: boolean
  ssrTemplate: boolean
  templatizeComponentChildren?: boolean
}[] = [
  { label: 'client', ssr: false, ssrTemplate: false },
  { label: 'ssr', ssr: true, ssrTemplate: false },
  { label: 'ssr-template', ssr: true, ssrTemplate: true },
  // Client emit with COMPONENT children absorbed into the enclosing `_tpl`
  // (`templatizeComponentChildren`). This is the combinatoric oracle for that
  // option's native parity: a hand corpus can only lock the shapes someone
  // thought of, and this feature's whole surface is a POSITIONAL gate over
  // parent kinds × child kinds, which is exactly where the space between the
  // known shapes lives.
  { label: 'client-tpl-components', ssr: false, ssrTemplate: false, templatizeComponentChildren: true },
  // The SSR emit reads the CLIENT's option to work out which elements the
  // client templates, and brackets their fixed placeholder children (#4385 D),
  // so both SSR emits are a function of it too.
  { label: 'ssr-tpl-components', ssr: true, ssrTemplate: false, templatizeComponentChildren: true },
  {
    label: 'ssr-template-tpl-components',
    ssr: true,
    ssrTemplate: true,
    templatizeComponentChildren: true,
  },
]

/**
 * Reach of the fixed-child arm (#4385 D): both SSR emits must actually bracket
 * a placeholder child somewhere in the sweep, or the arm proves nothing about
 * them. The `_ssr` form is a hole between `<!--$-->` and `<!--/$-->` statics in
 * an emit carrying `_escSole` (a sole hole never has markers).
 */
function noteSlotReach(
  reach: { slot: number; baked: number; cond: number; early: number; placed: number; live: number; wrapped: number; awaited: number },
  js: string,
  ssr: boolean,
  ssrTemplate: boolean,
) {
  if (!ssr && js.includes('_cond(')) reach.cond++
  if (!ssr && js.includes('((__v0) => _tpl(')) reach.early++
  if (ssrTemplate && js.includes('_ssrDeferred(() => _ssr(')) reach.placed++
  if (!ssr && js.includes('_liveSpread(<')) reach.live++
  if (!ssr && js.includes('_wrapSpread(rest, 1)')) reach.wrapped++
  if (!ssr && js.includes('{..._wrapSpread((await aw(20)), 1)}')) reach.awaited++
  if (ssr && !ssrTemplate && js.includes('_slot(')) reach.slot++
  if (ssrTemplate && js.includes('<!--$-->", "<!--/$-->') && js.includes('_escSole(')) reach.baked++
}

/** Every `<Ns.CompN>` as `<NsCompN>`, except in the branch of a conditional. */
function renameMemberTags(src: string): string {
  const dots: number[] = []
  const visit = (node: unknown, inBranch: boolean): void => {
    if (Array.isArray(node)) for (const item of node) visit(item, inBranch)
    if (!node || typeof node !== 'object' || Array.isArray(node)) return
    const n = node as Record<string, unknown> & { type?: string }
    if (n.type === 'JSXMemberExpression' && !inBranch) dots.push((n.property as { start: number }).start - 1)
    const branches = { ConditionalExpression: ['consequent', 'alternate'], LogicalExpression: ['right'] }[n.type ?? '']
    for (const key of Object.keys(n)) visit(n[key], inBranch || branches?.includes(key) === true)
  }
  visit(parseSync('fuzz.tsx', src).program, false)

  return dots.sort((a, b) => b - a).reduce((text, at) => text.slice(0, at) + text.slice(at + 1), src)
}

describeNative('seeded differential fuzz — JS ≡ Rust, client + SSR', () => {
  test(`${SEEDS} seeds × ${MODES.length} modes are byte-identical`, { timeout: SWEEP_TIMEOUT_MS }, () => {
    const failures: string[] = []
    let firstDivergence = ''
    const reach = { slot: 0, baked: 0, cond: 0, early: 0, placed: 0, live: 0, wrapped: 0, awaited: 0 }
    let containerSeeds = 0
    const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1)
    for (const seed of new Set([...seeds, ...FOUND_SEEDS])) {
      const src = genComponent(seed)
      if (src.includes('const ms = signal(1)')) containerSeeds++
      for (const { label, ssr, ssrTemplate, templatizeComponentChildren: tcc } of MODES) {
        const jsResult = transformJSX_JS(src, 'fuzz.tsx', {
          ssr,
          ssrTemplate,
          templatizeComponentChildren: tcc === true,
        })
        const js = jsResult.code
        noteSlotReach(reach, js, ssr, ssrTemplate)
        let rs: string
        let rsMappings: string | undefined
        try {
          const rsResult = nativeTransform!(
            src,
            'fuzz.tsx',
            ssr,
            null,
            false,
            undefined,
            ssrTemplate,
            tcc === true,
          )
          rs = rsResult.code
          rsMappings = rsResult.mapMappings ?? undefined
        } catch (err) {
          // A native PANIC must name its seed — a bare thrown error from the
          // loop aborts the sweep with no way to reproduce it.
          failures.push(`seed=${seed} mode=${label} (native threw)`)
          if (!firstDivergence) {
            firstDivergence = `\n── native threw (seed=${seed} mode=${label}) ──\n${src}\n${String(err)}`
          }
          continue
        }
        for (const [which, out] of [['JS', js], ['native', rs]] as const) {
          if (parseSync('fuzz.tsx', out).errors.length > 0) {
            failures.push(`seed=${seed} mode=${label} (${which} output does not parse)`)
            if (!firstDivergence) {
              firstDivergence = `\n── ${which} output does not parse (seed=${seed} mode=${label}) ──\n${src}\n── output ──\n${out}`
            }
          }
        }
        // The source map is part of the contract (#4418): same `mappings`.
        if (js === rs && rsMappings !== jsResult.map?.mappings) {
          failures.push(`seed=${seed} mode=${label} (source map differs)`)
          if (!firstDivergence) {
            firstDivergence = `\n── source map differs (seed=${seed} mode=${label}) ──\n${src}\n── JS ──\n${jsResult.map?.mappings}\n── native ──\n${rsMappings}`
          }
        }
        if (js !== rs) {
          failures.push(`seed=${seed} mode=${label}`)
          if (!firstDivergence) {
            const jl = js.split('\n')
            const rl = rs.split('\n')
            let diff = ''
            for (let i = 0; i < Math.max(jl.length, rl.length); i++) {
              if (jl[i] !== rl[i]) {
                diff = `line ${i}:\n  JS: ${jl[i]}\n  RS: ${rl[i]}`
                break
              }
            }
            firstDivergence = `\n── first divergent source (seed=${seed} mode=${label}) ──\n${src}\n── first differing line ──\n${diff}`
          }
        }
      }
    }
    expect(failures, `divergent seeds: ${failures.join(', ')}${firstDivergence}`).toEqual([])
    expect(reach.slot).toBeGreaterThan(0)
    expect(reach.baked).toBeGreaterThan(0)
    // The `_cond` arm (`genCondChild`) must reach the emit on a real share of
    // client compiles, or the backends' agreement on it is untested.
    console.warn(`[fuzz-equivalence] client compiles emitting _cond: ${reach.cond}`)
    expect(reach.cond).toBeGreaterThan(SEEDS / 20)
    // An element that takes a value early must be drawn for the client, and one that is
    // rendered where it is placed for the server.
    expect(reach.early).toBeGreaterThan(SEEDS / 10)
    expect(reach.placed).toBeGreaterThan(SEEDS / 10)
    // So must both element-spread emits (`insertSpreads`).
    expect(reach.live).toBeGreaterThan(SEEDS / 20)
    expect(reach.wrapped).toBeGreaterThan(SEEDS / 20)
    expect(reach.awaited).toBeGreaterThan(0)
    // The container arm must be drawn on a real share of seeds.
    expect(containerSeeds).toBeGreaterThan(SEEDS * 0.15)
  })

})

// Optional native installation must not decide whether the fallback is tested.
// Parsing is an independent oracle: two backends could agree on invalid code.
describe('seeded JavaScript fallback — client + SSR', () => {
  test(
    `${SEEDS} seeds × ${MODES.length} modes parse cleanly`,
    { timeout: SWEEP_TIMEOUT_MS },
    () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const src = genComponent(seed)
        for (const { label, ssr, ssrTemplate, templatizeComponentChildren: tcc } of MODES) {
          const output = transformJSX_JS(src, 'fuzz.tsx', {
            ssr,
            ssrTemplate,
            templatizeComponentChildren: tcc === true,
          }).code
          expect(output, `empty output: seed=${seed} mode=${label}`).not.toBe('')
          expect(
            parseSync('fuzz.tsx', output).errors,
            `invalid output: seed=${seed} mode=${label}\n${src}\n${output}`,
          ).toEqual([])
        }
      }
    },
  )

  // The async arm (#5006): an awaited expression is evaluated once, where the
  // async component body runs. Parsing proves no accessor holds one; the count
  // proves none was dropped or duplicated (a template once dropped a nested
  // element's key, and with it the key's `await`).
  test(
    `${SEEDS} seeds: every await in an async component survives exactly once`,
    { timeout: SWEEP_TIMEOUT_MS },
    () => {
      // `aw(6)` sits in an event handler, which the server emit drops.
      const count = (text: string) => text.match(/await aw\((?!6\))/g)?.length ?? 0
      let exercised = 0
      for (let seed = 1; seed <= SEEDS; seed++) {
        const src = genComponent(seed)
        const n = count(src)
        if (n === 0) continue
        exercised++
        for (const { label, ssr, ssrTemplate, templatizeComponentChildren: tcc } of MODES) {
          const out = transformJSX_JS(src, 'fuzz.tsx', {
            ssr,
            ssrTemplate,
            templatizeComponentChildren: tcc === true,
          }).code
          expect(count(out), `await count: seed=${seed} mode=${label}\n${src}\n${out}`).toBe(n)
        }
      }
      expect(exercised, 'the grammar stopped generating await').toBeGreaterThan(SEEDS * 0.15)
    },
  )

  // Backend agreement cannot see a bug both backends share: a member tag
  // (`<Ns.CompN>`) once compiled as a DOM element in BOTH, so its props were
  // unbranded arrows (#4368). The metamorphic oracle: renaming every member tag
  // to an identifier (`NsCompN`) must not change the emit beyond the tag text.
  // A member can be assigned at any time, so the identifiers are written too
  // (`REBIND`): an element used as a value takes both where the JSX stands.
  // Run for each backend that is present, every mode. A member tag in the branch
  // of a conditional keeps its name: it is a property read there, which decides
  // between `_cond` and `_mountSlot` (pinned in `cond-branch-emit.test.ts`).
  test(
    `${SEEDS} seeds: a member tag compiles like the same component bound to an identifier`,
    { timeout: SWEEP_TIMEOUT_MS },
    () => {
      const backends: Array<[string, (src: string, m: (typeof MODES)[number]) => string]> = [
        [
          'JS',
          (src, m) =>
            transformJSX_JS(src, 'fuzz.tsx', {
              ssr: m.ssr,
              ssrTemplate: m.ssrTemplate,
              templatizeComponentChildren: m.templatizeComponentChildren === true,
            }).code,
        ],
      ]
      if (nativeTransform) {
        const nt = nativeTransform
        backends.push([
          'native',
          (src, m) =>
            nt(src, 'fuzz.tsx', m.ssr, null, false, undefined, m.ssrTemplate === true, m.templatizeComponentChildren === true)
              .code,
        ])
      }
      const REBIND = '\nfunction rebind(C) { NsComp0 = NsComp1 = NsComp2 = NsComp3 = C }'
      let exercised = 0
      let compared = 0
      const failures: string[] = []
      for (let seed = 1; seed <= SEEDS; seed++) {
        const src = genComponent(seed) + REBIND
        if (!src.includes('<Ns.Comp')) continue
        exercised++
        const renamed = renameMemberTags(src)
        for (const m of MODES) {
          for (const [name, run] of backends) {
            const viaMember = run(src, m)
            const viaIdent = run(renamed, m).replace(/(<\/?)NsComp/g, '$1Ns.Comp')
            // A member tag in a branch keeps it a plain slot: reading the member is
            // a read made while the branch is built (`condJsxPure`).
            if (viaIdent.split('_cond(').length > viaMember.split('_cond(').length) continue
            compared++
            if (viaMember !== viaIdent && failures.length < 5) {
              failures.push(`seed=${seed} mode=${m.label} backend=${name}\n${src}\n── member ──\n${viaMember}\n── identifier ──\n${viaIdent}`)
            }
          }
        }
      }
      expect(exercised, 'the grammar stopped generating member tags').toBeGreaterThan(SEEDS * 0.05)
      expect(compared, 'most outputs are compared').toBeGreaterThan(exercised * MODES.length * backends.length * 0.7)
      expect(failures, failures.join('\n\n')).toEqual([])
    },
  )

  // A differential mode that never changes the output is a mode that proves
  // nothing — it would pass byte-identically against a backend where the option
  // was never implemented at all. This pins that the `client-tpl-components`
  // arm is ALIVE across the grammar, and in BOTH of its emit shapes: the append
  // form (`_mountChild`, no placeholder comment — where the measured win comes
  // from) and the mixed form (`_mountSlot` + `<!>`). Thresholds are ~⅓ below the
  // observed values so ordinary grammar drift doesn't red it, while a mode that
  // silently went dead does.
  test(
    `the ${MODES[3]!.label} mode actually changes the emit`,
    { timeout: SWEEP_TIMEOUT_MS },
    () => {
      let measured = 0
      let differs = 0
      let appendForm = 0
      let componentSlotForm = 0
      // A component hole is emitted as its own JSX (`_mountSlot(<Comp />, …)`), so
      // an uppercase tag right after the paren is the placeholder form and nothing
      // else — an expression hole is `_mountSlot(expr` or `_mountSlot(() =>`.
      const COMPONENT_SLOT = /_mountSlot\(<[A-Z]/
      const lateNodes = (code: string): number => code.split('_lateNode(() =>').length
      for (let seed = 1; seed <= SEEDS; seed++) {
        const src = genComponent(seed)
        // Measured over the grammar as it stood: an async seed (#5006) keeps
        // every tree holding an `await` on h(), so it absorbs nothing. The
        // other seeds draw exactly the source they drew before that arm.
        if (isAsyncSeed(seed)) continue
        measured++
        const off = transformJSX_JS(src, 'fuzz.tsx', {}).code
        const on = transformJSX_JS(src, 'fuzz.tsx', { templatizeComponentChildren: true }).code
        if (off !== on) differs++
        // One that 0.59 absorbed and that has a live spread now is made at its mount instead.
        if (on.includes('_mountChild(') || lateNodes(on) > lateNodes(off)) appendForm++
        if (COMPONENT_SLOT.test(on)) componentSlotForm++
      }
      // Measured at SEEDS=5000 before the async arm (#5006) existed, over every
      // seed: differs=890 (17.8%), append=890, componentSlot=0. Async seeds are
      // skipped above, so the rest draw that same grammar.
      // The floor is well under the observed rate so ordinary grammar drift does
      // not red it, while a mode that went dead does. It was 0.2 when the option
      // also emitted a placeholder form; declining those shapes instead of
      // absorbing them is what moved the rate, and 890/5000 is the honest figure.
      expect(differs, 'option had no effect on any seed').toBeGreaterThan(measured * 0.1)
      // Not a coincidence, and the sharpest statement of what the option now does:
      // it changes the emit EXACTLY when it absorbs. Every shape it declines bails
      // to `h()`, which is byte-identical to the option being off.
      expect(appendForm, 'the option changed an emit without absorbing').toBe(differs)
      // A component NEVER goes through a `<!>` placeholder any more: the shapes
      // that used to (static content after a component) bail the whole element to
      // `h()` instead, because a placeholder-bearing template cannot be adopted by
      // hydration and so cost more retention than the absorb ever bought. This
      // counted ~19% of seeds before that change, so it is a live assertion over
      // the grammar, not a vacuous zero.
      expect(componentSlotForm, 'component placeholder form must no longer exist').toBe(0)
    },
  )
})
