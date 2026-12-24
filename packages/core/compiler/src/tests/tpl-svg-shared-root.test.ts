/**
 * Tags HTML shares with SVG (`a`, `font`, `script`, `style`, `title`), #5285,
 * in both backends.
 *
 * A template ROOTED at one cannot be namespaced by its tag: the same
 * `<title>` is SVG inside `<circle>` and HTML in `<head>`. The compiler does
 * not guess: the template is placed (flag 64), built in the namespace of the
 * parent that is being mounted into. Content the parser would move out of SVG
 * (`<a><span>`) cannot be SVG, so it is HTML. Inside one template a shared tag
 * keeps its parent's context, so an HTML breakout tag under `<svg><a>` keeps
 * the h() path as one under `<g>` does. The runtime half is
 * `runtime-dom/src/tests/tpl-svg-shared-root.browser.test.tsx`.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { transformJSX } from '../index'
import { rocketstyleCollapseKey, transformJSX_JS } from '../jsx'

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
    const m = /, (\d+)(?:, [^,]+)?$/.exec(out.slice(start, end))
    flags.push(m ? (m[1] as string) : null)
  }

  return flags
}

const CASES: { name: string; src: string; flags: (string | null)[] }[] = [
  // Placed at insertion.
  { name: 'a <title> root (the tooltip shape)', src: 'export const T = (p) => <title class="t">{p.text}</title>', flags: ['64'] },
  { name: 'a text-only <a> root (zero\'s Link shape)', src: 'export const L = (p) => <a href={p.href} class="l">{p.label}</a>', flags: ['64'] },
  { name: 'an <a> root with SVG content is placed, not guessed SVG', src: 'export const L = () => <a href="#"><text>t</text></a>', flags: ['64'] },
  { name: 'a shared tag is looked through', src: 'export const L = () => <a href="#"><title>t</title><circle r="1" /></a>', flags: ['64'] },
  { name: 'an <svg> icon in a link breaks nothing out: placed', src: 'export const L = () => <a href="#"><svg><path d="M0" /></svg>Home</a>', flags: ['64'] },
  // Content that breaks out of SVG content is HTML.
  { name: 'an <a> root with an HTML breakout child is HTML', src: 'export const L = () => <a href="#"><span>s</span></a>', flags: [null] },
  { name: 'with SVG and HTML content: the breakout decides HTML', src: 'export const L = () => <a href="#"><text>t</text><span>s</span></a>', flags: [null] },
  { name: 'a breakout below a nested shared tag decides HTML', src: 'export const L = () => <a href="#"><font><span>x</span></font></a>', flags: [null] },
  { name: 'a <font> child breaks out (as with a color, face or size attribute): HTML', src: 'export const L = () => <a href="#"><font>t</font></a>', flags: [null] },
  { name: 'an <svg> icon plus <span> text is HTML', src: 'export const L = () => <a href="#"><svg><path d="M0" /></svg><span>Home</span></a>', flags: [null] },
  // Whatever the JSX parent is, the DOM parent decides.
  { name: 'a child passed to a component is placed (<Icon><title>)', src: 'export const B = () => <button><Icon><title>Close</title><path d="M0 0" /></Icon></button>', flags: ['65'] },
  { name: 'a child of a component under <svg> is placed (<svg><FO><a>)', src: 'export const F = () => <svg><FO><a href="#">x</a></FO></svg>', flags: ['65'] },
  { name: 'a keyed <For> row root is placed', src: 'export const R = (p) => <ul><For each={p.rows} by={(r) => r.id}>{(r) => <a href="#">{r.label}</a>}</For></ul>', flags: ['64'] },
  { name: 'a <title> in a <g> template is part of it (loom\'s graph node)', src: 'export const G = (p) => <g {...p}><title>{p.t}</title></g>', flags: ['2'] },
  { name: 'a <title> child of an h() <g> is placed', src: 'export const G = (p) => <g><Icon /><title>{p.t}</title></g>', flags: ['65'] },
  { name: 'an <a> child of an h() <p> is placed', src: 'export const H = (p) => <p><Icon /><a href={p.h}>x</a></p>', flags: ['65'] },
  { name: 'a non-shared root is unchanged', src: 'export const D = () => <div><a href="#">x</a></div>', flags: [null] },
  { name: '<span> under <svg><a> keeps the h() path (the #5296 recheck shape)', src: 'export const N = () => <svg><a href="#"><span>x</span></a></svg>', flags: ['1'] },
  { name: '<span> under <g><a>: h() path', src: 'export const N = () => <g><a href="#"><span>x</span></a></g>', flags: ['1'] },
  { name: '<span> under an h() <g><Icon /><a>: h() path', src: 'export const N = () => <g><Icon /><a href="#"><span>x</span></a></g>', flags: ['1'] },
  { name: '<span> under <a> in HTML keeps its template', src: 'export const N = () => <div><a href="#"><span>x</span></a></div>', flags: [null] },
  { name: '<foreignObject> returns to HTML below a shared tag', src: 'export const N = () => <svg><a href="#"><foreignObject><div>x</div></foreignObject></a></svg>', flags: [null] },
]

describe('_tpl shared-tag roots and contexts (compile-time, #5285)', () => {
  it.each(CASES)('JS backend: $name', ({ src, flags }) => {
    expect(tplFlags(js(src))).toEqual(flags)
  })

  it.each(CASES)('Rust backend emits the same: $name', ({ src }) => {
    const out = rust(src)
    if (out === null) return
    expect(out).toBe(js(src))
  })

  it('a hole child is placed', () => {
    const src = 'export const L = (p) => <div>{p.on() && <a href="#">x</a>}</div>'
    const out = js(src)
    expect(out).toContain('_tpl("<a href=\\"#\\">x</a>", () => null, 64)')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })

  it('no placed root keeps the h() path for its namespace', () => {
    const src = 'export const L = (p) => <a href={p.href}>{p.label}</a>'
    const out = js(src)
    expect(out).toMatch(/_tpl\("<a[ >]/)
    expect(out).not.toContain('h("a"')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })
})

describe('the calls that hold a baked shared-tag root (#5285)', () => {
  it('an arm of `_cond` is a function that builds it, not a string', () => {
    const src = 'import { signal } from "@pyreon/reactivity"; export const C = () => { const on = signal(true); return <a>{on() ? <title>x</title> : <b>y</b>}</a> }'
    const out = js(src)
    expect(out).toContain('_cond(on, () => (_tpl("<title>x</title>", () => null, 64)), "<b>y</b>"')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })

  const collapse = (src: string, templateHtml: string): string => {
    const keys = ['a', 'b'].map((state) => rocketstyleCollapseKey('Link', { state }, 'x'))
    const sites = new Map(keys.map((key) => [key, { templateHtml, lightClass: 'L', darkClass: 'D', rules: [], ruleKey: key }]))
    const options = { collapseRocketstyle: { candidates: new Set(['Link']), sites, modeContext: { name: 'context', source: '@pyreon/ui-core' } } }
    const out = transformJSX_JS(src, 'c.tsx', options).code
    // Rust where the binary is built, the JS backend again where it is not.
    expect(transformJSX(src, 'c.tsx', options).code).toBe(out)

    return out
  }

  const CALLS = [
    ['__rsCollapse', '<Link state="a">x</Link>'],
    ['__rsCollapseH', '<Link state="a" onClick={go}>x</Link>'],
    ['__rsCollapseDyn', '<Link state={on ? "a" : "b"}>x</Link>'],
    ['__rsCollapseDynH', '<Link state={on ? "a" : "b"} onClick={go}>x</Link>'],
  ] as const

  it.each(CALLS)('%s carries the flag', (name, jsx) => {
    const src = `export const C = (on, go) => ${jsx}`
    expect(collapse(src, '<a href="#">x</a>')).toMatch(new RegExp(`${name}\\(.*, null, 64\\)`, 's'))
    // HTML content ends SVG content, and any other tag needs no parent.
    for (const html of ['<a href="#"><span>x</span></a>', '<button>x</button>', '<abbr>x</abbr>']) {
      const out = collapse(src, html)
      expect(out).toContain(`${name}(`)
      expect(out).not.toContain(', null, 64)')
    }
  })
})
