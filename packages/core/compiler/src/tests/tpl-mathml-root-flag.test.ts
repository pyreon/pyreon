/**
 * `_tpl` flag 4 — a template rooted at a bare MathML element is marked at
 * COMPILE time, in both backends (#5279).
 *
 * `innerHTML` enters MathML foreign content only at a literal `<math>`, so a
 * template string rooted at `<mi>` / `<mrow>` parsed as HTML elements
 * (`HTMLUnknownElement`, XHTML namespace). The compiler marks it from the root
 * tag (`MATHML_ROOT_TAGS`) and the runtime parses it inside a `<math>` wrapper;
 * the same mechanism as SVG's flag 2 (`tpl-svg-root-flag.test.ts`). The runtime
 * half is `runtime-dom/src/tests/tpl-mathml-root.browser.test.tsx`.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type NativeTransform = (code: string, filename: string, ssr: boolean, knownSignals: string[] | null) => {
  code: string
}

let nativeTransform: NativeTransform | null = null

try {
  // A napi `.node` addon cannot be loaded through `await import()`.
  const requireAddon = createRequire(import.meta.url)
  const here = dirname(fileURLToPath(import.meta.url))
  nativeTransform = (
    requireAddon(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformJsx: NativeTransform }
  ).transformJsx
} catch {
  // Native not built — the Rust half is skipped; native-equivalence reports it.
}

const js = (code: string): string => transformJSX_JS(code, 'c.tsx').code
const rust = (code: string): string | null => nativeTransform?.(code, 'c.tsx', false, null).code ?? null

/** The flag arguments of every `_tpl(...)` call in `out`, in order (null: no flag). */
function tplFlags(out: string): (string | null)[] {
  const flags: (string | null)[] = []
  for (let start = out.indexOf('_tpl('); start >= 0; start = out.indexOf('_tpl(', start + 1)) {
    // Walk to the call's closing paren, skipping string literals.
    let depth = 0
    let end = -1
    for (let i = start + 4; i < out.length && end < 0; i++) {
      const c = out[i]
      if (c === '"') {
        for (i++; out[i] !== '"'; i++) if (out[i] === '\\') i++
      } else if (c === '(') depth++
      else if (c === ')' && --depth === 0) end = i
    }
    const m = /, (\d)(?:, [^,]+)?$/.exec(out.slice(start, end))
    flags.push(m ? (m[1] as string) : null)
  }

  return flags
}

const CASES: { name: string; src: string; flags: (string | null)[] }[] = [
  { name: 'bare <mi> root (the #5279 shape)', src: 'export const F = () => <mi data-x="1">x</mi>', flags: ['4'] },
  { name: 'bare <mrow> root', src: 'export const H = () => <mrow><mi>x</mi></mrow>', flags: ['4'] },
  { name: '<mi> root with a binding', src: 'export const F = () => <mi class={c()}>{t()}</mi>', flags: ['4'] },
  { name: 'dashed root <annotation-xml>', src: 'export const F = () => <annotation-xml encoding="text/html"><b>x</b></annotation-xml>', flags: ['4'] },
  { name: '<semantics> root', src: 'export const F = () => <semantics><mi>x</mi><annotation>x</annotation></semantics>', flags: ['4'] },
  { name: '<mi> as a component child (re-mountable too)', src: 'export const F = () => <Show when={x}><mi class="a">x</mi></Show>', flags: ['5'] },
  {
    // Under an HTML element: a hole whose JSX ancestry shows MathML stays on the
    // h() path and builds no row template (the last case below).
    name: 'keyed <mi> row (re-mountable, key argument)',
    src: 'export const F = () => <div>{xs().map((x) => <mi key={x}>{x}</mi>)}</div>',
    flags: [null, '5'],
  },
  { name: 'a <math> root opens MathML by itself', src: 'export const F = () => <math><mrow><mi>x</mi></mrow></math>', flags: [null] },
  { name: 'HTML root', src: 'export const F = () => <div class="a"><span>{t()}</span></div>', flags: [null] },
  { name: 'SVG root keeps flag 2', src: 'export const F = () => <g class="a"><path /></g>', flags: ['2'] },
  // HTML that ends foreign content: the parser moves a "breakout" tag out of a
  // non-integration SVG/MathML element, so the template string would lose it;
  // the element keeps the h() path (`foreignChildrenBreakOut`, #5296 review)
  // and each child element is its own template, rooted where h() puts it.
  {
    name: '<annotation-xml> with an expression encoding and an HTML child: h() path',
    src: 'export const F = (p) => <annotation-xml encoding={p.enc()}><span>x</span></annotation-xml>',
    flags: ['1'],
  },
  {
    name: '<annotation-xml> with an expression encoding and a MathML child: h() path (h() reads the value)',
    src: 'export const F = (p) => <annotation-xml encoding={p.enc()}><mi>x</mi></annotation-xml>',
    flags: ['5'],
  },
  {
    name: '<annotation-xml> with an expression encoding and an <svg> child keeps its template',
    src: 'export const F = (p) => <annotation-xml encoding={p.enc()}><svg><circle /></svg></annotation-xml>',
    flags: ['4'],
  },
  {
    name: '<annotation-xml> with a spread (encoding unknown) and an HTML child: h() path',
    src: 'export const F = (p) => <annotation-xml {...p}><span>x</span></annotation-xml>',
    flags: ['1'],
  },
  {
    name: '<annotation-xml> with a non-HTML encoding and a breakout child: h() path',
    src: 'export const F = () => <annotation-xml encoding="image/svg+xml"><div>x</div></annotation-xml>',
    flags: ['1'],
  },
  {
    name: 'an HTML encoding is matched without case',
    src: 'export const F = () => <annotation-xml encoding="Application/XHTML+XML"><div>x</div></annotation-xml>',
    flags: ['4'],
  },
  { name: '<div> under <mrow>: h() path', src: 'export const F = () => <mrow><mi>a</mi><div>d</div></mrow>', flags: ['5', '1'] },
  { name: 'a breakout tag through a fragment: h() path', src: 'export const F = () => <mrow><><p>d</p></></mrow>', flags: ['1'] },
  { name: '<div> inside <mi> (a text integration point) keeps its template', src: 'export const F = () => <mrow><mi><div>d</div></mi></mrow>', flags: ['4'] },
  { name: '<p> under <g>: h() path', src: 'export const F = () => <g><p>p</p></g>', flags: ['1'] },
  { name: '<span> under <mrow> inside <math>: h() path', src: 'export const F = () => <math><mrow><span>s</span></mrow></math>', flags: ['1'] },
  {
    name: 'HTML inside <foreignObject> keeps its template',
    src: 'export const F = () => <svg><foreignObject><div>x</div></foreignObject></svg>',
    flags: [null],
  },
  { name: 'a non-breakout HTML name under <mrow> keeps its template', src: 'export const F = () => <mrow><button>b</button></mrow>', flags: ['4'] },
  // The whole presentation vocabulary (MathML Core plus the MathML 3 names).
  ...['mfrac', 'msqrt', 'mroot', 'msubsup', 'munderover', 'mmultiscripts', 'mtable', 'mtr', 'mtd', 'mspace', 'mpadded',
    'mphantom', 'menclose', 'merror', 'mstyle', 'mtext', 'ms', 'mn', 'mo', 'maction', 'mfenced', 'mglyph', 'mstack',
    'mlongdiv', 'mprescripts', 'none'].map((tag) => ({
    name: `<${tag}> root`,
    src: `export const F = () => <${tag} id="x"><mi>x</mi></${tag}>`,
    flags: ['4'] as (string | null)[],
  })),
]

describe('_tpl MathML-root flag (compile-time)', () => {
  it.each(CASES)('JS backend: $name', ({ src, flags }) => {
    expect(tplFlags(js(src))).toEqual(flags)
  })

  it.each(CASES)('Rust backend emits the same: $name', ({ src }) => {
    const out = rust(src)
    if (out === null) return
    expect(out).toBe(js(src))
  })

  it('a static MathML-rooted conditional arm is not baked into a flagless template string', () => {
    // `_cond` builds a baked arm with `_tpl(html, NULL_BIND)` (no flags), so a
    // MathML root must stay a thunk over its own (flagged) template.
    const src = 'export const F = () => <div>{on() ? <mi>a</mi> : null}</div>'
    const out = js(src)
    expect(out).not.toContain('_cond(on, "')
    expect(out).toContain('_cond(on, () => (_tpl("<mi>a</mi>", () => null, 4))')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })

  it('a keyed row in a hole under <math> builds no template (foreign content, h() path)', () => {
    const src = 'export const F = () => <math>{xs().map((x) => <mi key={x}>{x}</mi>)}</math>'
    const out = js(src)
    expect(out).not.toContain('_tpl("<mi')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })

  it('a hole under a MathML-only root is walked on the h() path (foreign content)', () => {
    // `<mrow>{on() && <a>x</a>}</mrow>`: in MathML content `<a>` is a MathML
    // element, which only the parent can tell, so the hole keeps its JSX on the
    // h() path, as a hole under `<math>` or an SVG-only tag does.
    const src = 'export const F = () => <mrow>{on() && <a href="#">x</a>}</mrow>'
    const out = js(src)
    expect(out).not.toContain('_tpl("<a')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })
})
