/**
 * Tags HTML shares with SVG (`a`, `font`, `script`, `style`, `title`), #5285,
 * decided at COMPILE time in both backends.
 *
 * A template ROOTED at one cannot be namespaced by its tag: the same
 * `<title>` is SVG inside `<circle>` and HTML in `<head>`. Its content decides
 * when it can (an SVG-only element in it: flag 2; an HTML element: no flag);
 * otherwise the root keeps the h() path, which takes the namespace from the
 * parent it is mounted in. Inside one template a shared tag keeps its
 * parent's context, so an HTML breakout tag under `<svg><a>` keeps the h()
 * path as one under `<g>` does. The runtime half is
 * `runtime-dom/src/tests/tpl-svg-shared-root.browser.test.tsx`.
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
  // Nothing decides: the root keeps the h() path (its children may template).
  { name: 'text-only <title> root (the tooltip shape)', src: 'export const T = (p) => <title class="t">{p.text}</title>', flags: [] },
  { name: 'text-only <a> root', src: 'export const L = () => <a href="#" class="l">link</a>', flags: [] },
  { name: '<a> root around a component only', src: 'export const L = (p) => <a href="#"><Icon /></a>', flags: [] },
  // Both decide: the root keeps the h() path; each child is its own template.
  { name: '<a> root with SVG and HTML content (both decide)', src: 'export const L = () => <a href="#"><text>t</text><span>s</span></a>', flags: ['3', '1'] },
  // The content decides.
  { name: '<a> root with an SVG child is SVG', src: 'export const L = () => <a href="#"><text>t</text></a>', flags: ['2'] },
  { name: '<a> root with an HTML child is HTML', src: 'export const L = () => <a href="#"><span>s</span></a>', flags: [null] },
  { name: 'a shared tag is looked through', src: 'export const L = () => <a href="#"><title>t</title><circle r="1" /></a>', flags: ['2'] },
  { name: 'an <svg> icon in a link decides nothing; the HTML text does', src: 'export const L = () => <a href="#"><svg><path d="M0" /></svg><span>Home</span></a>', flags: [null] },
  { name: 'a non-shared root is unchanged', src: 'export const D = () => <div><a href="#">x</a></div>', flags: [null] },
  // Inside one template a shared tag keeps its parent's context.
  { name: '<span> under <svg><a> keeps the h() path (the #5296 recheck shape)', src: 'export const N = () => <svg><a href="#"><span>x</span></a></svg>', flags: ['1'] },
  { name: '<span> under <g><a>: h() path', src: 'export const N = () => <g><a href="#"><span>x</span></a></g>', flags: ['1'] },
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

  it('a text-only <a> in a hole keeps the h() path (its parent decides at mount)', () => {
    const src = 'export const L = (p) => <div>{p.on() && <a href="#">x</a>}</div>'
    const out = js(src)
    expect(out).toContain('() => (<a href="#">x</a>)')
    expect(out).not.toContain('_tpl("<a')
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
  })
})
