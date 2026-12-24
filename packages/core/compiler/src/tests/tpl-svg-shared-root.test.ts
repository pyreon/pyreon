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

describe('an element in a variable that is shown in a <foreignObject>', () => {
  const link = '<a href={url(1)}>t</a>'
  const inHtml = (shown: string): string => `<foreignObject><div>${shown}</div></foreignObject>`
  /** The flags of the templates that are rooted at the element, in both backends. */
  const flagsOf = (setup: string, shown: string): (string | null)[] => {
    const src = `import { url, o, on, items, keep, Card } from './x'\nexport const In = () => { ${setup}; return ${shown} }`
    const out = js(src)
    const r = rust(src)
    if (r !== null) expect(r).toBe(out)
    const roots = Array.from(out.matchAll(/_tpl\("<([a-z]+)/gi), (m) => m[1] as string)

    return tplFlags(out).filter((_, i) => ['a', 'title', 'font'].includes(roots[i] as string))
  }

  it.each([
    ['a with a call', link],
    ['a with a property', '<a href={o.u}>t</a>'],
    ['a with a call as its text', '<a href="#f">{url(1)}</a>'],
    ['title with a call', '<title id={url(1)}>x</title>'],
    ['title with a property', '<title id={o.u}>x</title>'],
    ['font with a call', '<font id={url(1)}>x</font>'],
  ])('is HTML: %s', (_, element) => {
    expect(flagsOf(`const el = ${element}`, inHtml('{el}'))).toEqual(['128'])
  })

  it.each([
    ['with a type', `const el = (${link} as unknown)`, inHtml('{el}'), 1],
    ['a condition', `const el = on ? ${link} : null`, inHtml('{el}'), 1],
    ['both sides of a condition', `const el = on ? ${link} : <a href={url(2)}>u</a>`, inHtml('{el}'), 2],
    ['behind `&&`', `const el = on && ${link}`, inHtml('{el}'), 1],
    ['a list', `const el = [${link}, null, ${link}]`, inHtml('{el}'), 2],
    ['rows', `const el = items.map((i) => ${link})`, inHtml('{el}'), 1],
    ['rows with a body', `const el = items?.map(function (i) { const n = i; return ${link} })`, inHtml('{el}'), 1],
    ['read in a function there', `const el = ${link}`, inHtml('{() => on && el}'), 1],
    ['a prop there', `const el = ${link}`, inHtml('<Card icon={el} />'), 1],
    ['in two of them', `const el = ${link}`, `<g>${inHtml('{el}')}${inHtml('{el}')}</g>`, 1],
    ['in one that is in a variable too', `const el = ${link}; const box = ${inHtml('{el}')}`, '<g>{box}</g>', 1],
    ['in a tag of MathML with HTML in it', `const el = ${link}`, '<mrow><mtext>{el}</mtext></mrow>', 1],
    ['in a <div> that is in a variable', `const el = ${link}; const box = <div>{el}</div>`, '<foreignObject>{box}</foreignObject>', 1],
    ['in two of these', `const el = ${link}; const box = <p>{el}</p>; const all = <div>{box}</div>`, '<foreignObject>{all}</foreignObject>', 1],
    ['shown only when it is there', `const el = on && ${link}`, `<g>{el && ${inHtml('{el}')}}</g>`, 1],
    ['asked with a second condition', `const el = on && ${link}`, `<g>{o.u && el && ${inHtml('{el}')}}</g>`, 1],
    ['asked in a `?:`', `const el = on ? ${link} : null`, `<g>{el ? ${inHtml('{el}')} : null}</g>`, 1],
    ['asked in an `if`', `const el = on ? ${link} : null; if (!el) return null`, inHtml('{el}'), 1],
  ])('is HTML: %s', (_, setup, shown, count) => {
    expect(flagsOf(setup, shown)).toEqual(Array.from({ length: count }, () => '128'))
  })

  it.each([
    ['one use is outside', `const el = ${link}`, `<g>{el}${inHtml('{el}')}</g>`],
    ['an <svg> in the <foreignObject>', `const el = ${link}`, '<foreignObject><svg>{el}</svg></foreignObject>'],
    ['no <foreignObject>', `const el = ${link}`, '<g>{el}</g>'],
    ['an attribute of the <foreignObject>', `const el = ${link}`, '<foreignObject data-x={el}><div /></foreignObject>'],
    ['it is not used', `const el = ${link}`, inHtml('x')],
    ['a <g> that is in a variable', `const el = ${link}; const box = <g>{el}</g>`, inHtml('{box}')],
    ['it is only asked about', `const el = ${link}`, `<g>{el && ${inHtml('x')}}</g>`],
    ['`||` shows it', `const el = ${link}`, `<g>{el || ${inHtml('{el}')}}</g>`],
    ['a condition with a call reads it', `const el = ${link}`, `<g>{keep(el) && ${inHtml('{el}')}}</g>`],
    ['it is given away', `const el = ${link}; keep(el)`, inHtml('{el}')],
    ['it gets another name', `const el = ${link}; const other = el`, inHtml('{other}')],
    ['it gets another value', `let el = ${link}; if (on) el = null`, inHtml('{el}')],
    ['the list changes', `const el = [${link}]; el.push(null)`, inHtml('{el}')],
    ['the name is another variable there', `const el = ${link}`, `<g>{el}{items.map((el) => ${inHtml('{el}')})}</g>`],
  ])('stays with the place of the component: %s', (_, setup, shown) => {
    expect(flagsOf(setup, shown)).toEqual(['64'])
  })

  it('stays with the place of the component: it is declared twice', () => {
    const src = `import { url } from './x'\nexport const In = () => { var el = ${link}; var el = null; return ${inHtml('{el}')} }`
    // Only the flag: the backends show such a variable with two different helpers.
    for (const out of [js(src), rust(src)]) if (out !== null) expect(tplFlags(out)).toEqual(['64', '2'])
  })

  it('one that is built at its mount keeps its flags', () => {
    expect(flagsOf('const el = <a href="#1">t</a>', inHtml('{el}'))).toEqual(['65'])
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
