/**
 * What an element's spread compiles to (#5405). One rule on every element path:
 * the spread behaves like the same props written by name.
 *
 * - The element becomes a TEMPLATE only when the spread can be applied last and
 *   simply overwrite what is baked: it is the root's last attribute, only plain
 *   values stand before it, and the element has children of its own.
 * - Otherwise it keeps the h() path and the spread is wrapped,
 *   `{..._wrapSpread(p, 1)}`, so a getter in it stays live.
 * - A spread whose ARGUMENT reads something live can change its names too: the
 *   element goes to `_liveSpread`, each spread as `_spreadN` at its place.
 * - The server renders once: always `_wrapSpread`.
 *
 * Both backends, byte for byte, source maps included.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type NativeTransform = (
  ...args: [
    code: string,
    filename: string,
    ssr: boolean,
    known: string[] | null,
    lens?: boolean,
    collapse?: undefined,
    ssrTemplate?: boolean,
    tcc?: boolean,
  ]
) => { code: string; usesTemplates?: boolean | null; mapMappings?: string | null }

let nativeTransform: NativeTransform | null = null

try {
  const requireAddon = createRequire(import.meta.url)
  const here = dirname(fileURLToPath(import.meta.url))
  nativeTransform = (
    requireAddon(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformJsx: NativeTransform }
  ).transformJsx
} catch {
  // The JS contract still runs; native parity runs when the addon is built.
}

const MODES = [
  { ssr: false, ssrTemplate: false, tcc: false },
  { ssr: false, ssrTemplate: false, tcc: true },
  { ssr: true, ssrTemplate: false, tcc: false },
  { ssr: true, ssrTemplate: true, tcc: false },
] as const

/** The client output, after both backends agreed on it in every mode. */
function emit(jsx: string, head = 'const A = (p) => ', tail = ''): { client: string; ssr: string } {
  const src = `${head}${jsx}${tail}`
  const outs = MODES.map(({ ssr, ssrTemplate, tcc }) => {
    const js = transformJSX_JS(src, 'a.tsx', { ssr, ssrTemplate, templatizeComponentChildren: tcc })
    expect(parseSync('a.tsx', js.code).errors, js.code).toEqual([])
    if (nativeTransform) {
      const rs = nativeTransform(src, 'a.tsx', ssr, null, false, undefined, ssrTemplate, tcc)
      expect(rs.code).toBe(js.code)
      // The addon leaves the field out where JS says `false`.
      expect(rs.usesTemplates ?? false).toBe(js.usesTemplates ?? false)
      expect(rs.mapMappings ?? undefined).toBe(js.map?.mappings)
    }

    return js.code.slice(js.code.indexOf(head) + head.length, js.code.length - tail.length)
  })

  return { client: outs[0]!, ssr: outs[2]! }
}

describe('an element with a spread stays a template only when the spread is the last write', () => {
  it.each([
    ['the only attribute', '<b {...p}>x</b>'],
    ['after plain values', '<b title="a" hidden {...p}>x</b>'],
    ['an object literal without a read', '<b {...{ title: "a" }}>x</b>'],
  ])('template: %s', (_name, jsx) => {
    const { client } = emit(jsx)
    expect(client).toContain('_tpl(')
    expect(client).toContain('_applyProps(__root, ')
  })

  it.each([
    ['an attribute after it', '<b {...p} title="a">x</b>'],
    ['a handler after it', '<b {...p} onClick={go}>x</b>'],
    ['an expression before it (it would write again on its next change)', '<b title={s()} {...p}>x</b>'],
    ['a handler before it (both would fire)', '<b onClick={go} {...p}>x</b>'],
    ['a ref before it (both would run)', '<b ref={r} {...p}>x</b>'],
    ['a style before it (both would merge)', '<b style="color: red" {...p}>x</b>'],
    ['a key before it', '<b key="k" {...p}>x</b>'],
    ['two spreads', '<b {...p} {...q}>x</b>'],
    ['a component child', '<b {...p}><Icon /></b>'],
    ['a self-closing element', '<input {...p} />'],
    ['no child of its own: the spread may bring `children`', '<b {...p}></b>'],
    ['only a line break inside', '<b {...p}>\n  </b>'],
  ])('h(), wrapped: %s', (_name, jsx) => {
    const { client } = emit(jsx)
    expect(client).toContain('{..._wrapSpread(p, 1)}')
    expect(client).not.toContain('_applyProps(')
    expect(client).not.toContain('_liveSpread(')
  })

  it('a component keeps the branded form', () => {
    expect(emit('<Comp {...p} title="a" />').client).toContain('<Comp {..._wrapSpread(p)} title="a" />')
  })
})

describe('a live spread', () => {
  it.each([
    ['a call', '<input {...make()} />', '_liveSpread(<input _spread0={() => (make())} />)'],
    ['a member of the props', '<input {...p.attrs} />', '_liveSpread(<input _spread0={() => (p.attrs)} />)'],
    ['text inside', '<b {...make()}>x</b>', '_liveSpread(<b _spread0={() => (make())}>x</b>)'],
    ['an object holding a read', '<b {...{ title: s() }}>x</b>', '_liveSpread(<b _spread0={() => ({ title: s() })}>x</b>)'],
    [
      'every spread keeps its place, the plain one too',
      '<i {...p} title="a" {...make()} id="b" />',
      '_liveSpread(<i _spread0={() => (p)} title="a" _spread2={() => (make())} id="b" />)',
    ],
    [
      'an attribute by name stays as it is beside it',
      '<i {...make()} title={s()} onClick={once(go)} />',
      '_liveSpread(<i _spread0={() => (make())} title={() => s()} onClick={once(go)} />)',
    ],
    ['a name written twice: only the last counts', '<i title="a" {...make()} title="b" />', '_liveSpread(<i  _spread1={() => (make())} title="b" />)'],
    ['a child of an element gets braces', '<div><b {...make()}>x</b></div>', '<div>{_liveSpread(<b _spread0={() => (make())}>x</b>)}</div>'],
    ['a child of a component is made at its mount', '<Comp><b {...make()}>x</b></Comp>', '<Comp>{_lateNode(() => _liveSpread(<b _spread0={() => (make())}>x</b>))}</Comp>'],
    ['with an attribute behind it where the JSX stands, as in 0.59', '<Comp><b {...a} id="b">x</b></Comp>', '<Comp><b {..._wrapSpread(a, 1)} id="b">x</b></Comp>'],
    ['with an attribute behind a call, the same', '<Comp><b {...make()} id="b">x</b></Comp>', '<Comp>{_liveSpread(<b _spread0={() => (make())} id="b">x</b>)}</Comp>'],
    ['with a key, the same', '<Comp><b key={k.id} {...make()}>x</b></Comp>', '<Comp>{_liveSpread(<b key={k.id} _spread1={() => (make())}>x</b>)}</Comp>'],
    ['an element inside of it decides for itself', '<Comp><b {...a}><i {...make()}>x</i></b></Comp>', '<Comp><b {..._wrapSpread(a, 1)}>{_lateNode(() => _liveSpread(<i _spread0={() => (make())}>x</i>))}</b></Comp>'],
    ['JSX in the argument is walked', '<b {...make(<Icon n={s()} />)}>x</b>', '_liveSpread(<b _spread0={() => (make(<Icon n={_rp(() => s())} />))}>x</b>)'],
  ])('%s', (_name, jsx, out) => {
    expect(emit(jsx).client).toBe(out)
  })

  it('the server renders once: the plain wrapped spread', () => {
    const { ssr } = emit('<b title="a" {...make()} title="b">x</b>')
    expect(ssr).toBe('<b title="a" {..._wrapSpread(make(), 1)} title="b">x</b>')
  })

  // `_liveSpread` reads the spreads when the element is made, after every `await`
  // in it, and a hook in them would run without its component.
  const ASYNC = 'const s = signal(0); const A = async (p) => '
  const MAKE = '{..._wrapSpread(make(), 1)}'

  it.each([
    ['its only spread', '<b {...(await load())}>x</b>', '<b {..._wrapSpread((await load()), 1)}>x</b>'],
    ['a spread behind it', '<b {...make()} {...(await load())} />', `<b ${MAKE} {..._wrapSpread((await load()), 1)} />`],
    ['a spread before it', '<b {...(await load())} {...make()} />', `<b {..._wrapSpread((await load()), 1)} ${MAKE} />`],
    ['a part of a spread', '<b {...{ t: await load(), u: 1 }} {...make()} />', `<b {..._wrapSpread({ t: await load(), u: 1 }, 1)} ${MAKE} />`],
    ['an attribute', '<b {...make()} id={await load(s)} title={s()} />', `<b ${MAKE} id={await load(s())} title={() => s()} />`],
    ['a key', '<b {...make()} key={await load()} />', `<b ${MAKE} key={await load()} />`],
    ['a child', '<b {...make()}>{await load()}</b>', `<b ${MAKE}>{await load()}</b>`],
    ['a child further in', '<b {...make()}><i>{await load()}</i></b>', `<b ${MAKE}><i>{await load()}</i></b>`],
    ['a prop of a component in it', '<b {...make()}><C v={await load()} /></b>', `<b ${MAKE}><C v={await load()} /></b>`],
    ['a name written twice, first', '<b {...make()} title={await load()} title="own" />', `<b ${MAKE} title={await load()} title="own" />`],
    ['a name written twice, last', '<b {...make()} title="own" title={await load()} />', `<b ${MAKE} title="own" title={await load()} />`],
    ['a name written twice, both', '<b title={await a()} {...make()} title={await b()} />', `<b title={await a()} ${MAKE} title={await b()} />`],
  ])('an element with an await makes the call where it stands: %s', (_name, jsx, out) => {
    expect(emit(jsx, ASYNC).client).toBe(out)
  })

  it('a yield counts like an await', () => {
    expect(emit('<b {...make()}>{yield 1}</b>', 'function* A(p) { return ', ' }').client).toBe(`<b ${MAKE}>{yield 1}</b>`)
  })

  it.each([
    ['of a handler', '<b {...make()} onClick={async () => { await go() }} />', '<b _spread0={() => (make())} onClick={async () => { await go() }} />'],
    ['in the argument', '<b {...make(async () => await go())} />', '<b _spread0={() => (make(async () => await go()))} />'],
    ['given to a component in it', '<b {...make()}><C on={async () => { await go() }} /></b>', '<b _spread0={() => (make())}><C on={async () => { await go() }} /></b>'],
    ['of an element beside it', '<><i {...make()} /><b>{await load()}</b></>', '<i _spread0={() => (make())} />'],
  ])('an await that does not hold up the element leaves it live: %s', (_name, jsx, out) => {
    expect(emit(jsx, ASYNC).client).toContain(`_liveSpread(${out})`)
  })

  it('a component takes no part in it', () => {
    expect(emit('<Comp {...make()} />').client).toBe('<Comp {..._wrapSpread(make())} />')
  })

  it('an element that an earlier compile handed over is left alone', () => {
    const once = '_liveSpread(<b _spread0={() => (make())} title="a">x</b>)'
    expect(emit('<b {...make()} title="a">x</b>').client).toBe(once)
    expect(emit(once).client).toBe(once)
    expect(emit('<b {..._wrapSpread(p, 1)} title="a">x</b>').client).toBe('<b {..._wrapSpread(p, 1)} title="a">x</b>')
  })
})

describe('a custom element', () => {
  const line = (out: string, part: string) => out.split('\n').findIndex((l) => l.includes(part))

  it('takes its live spread through a helper of its own', () => {
    expect(emit('<x-el {...make()}>x</x-el>').client).toBe('_customSpread(<x-el _spread0={() => (make())}>x</x-el>)')
    const once = '_customSpread(<x-el _spread0={() => (make())} title="a">x</x-el>)'
    expect(emit(once).client).toBe(once)
  })

  it.each([
    ['a path of a prop', 'p.a.b', '"st"'],
    ['a signal', 'p.st()', '"st"'],
    ['a call', 'id()', '"st"'],
  ])('works a live attribute out in front of the content and writes it behind: %s', (_name, value) => {
    for (const [content, line059] of [['{w}', '_setChild(__e0, w)'], ['<Kid />', '_mountChild(']] as const) {
      const { client } = emit(`<p><x-el st={${value}}>${content}</x-el></p>`)
      if (!client.includes('_tpl(')) continue
      const order = ['_afterContent((v) => _setAttr(__e0, "st", v))', value.replace(/\(\)$/, ''), line059, '.r()'].map((part) => line(client, part))
      expect(order).not.toContain(-1)
      expect(order).toEqual(order.toSorted((a, b) => a - b))
    }
  })

  it('writes a fixed value behind the content, without the helper', () => {
    const { client } = emit('<p><x-el st={v}>{w}</x-el></p>')
    expect(client).not.toContain('_afterContent')
    expect(line(client, '"st"')).toBeGreaterThan(line(client, '_setChild(__e0, w)'))
  })

  it.each([
    ['a class', '<p><x-el class={p.a.b}>{w}</x-el></p>', '(v) => _setClass(__e0, v)'],
    ['a style', '<p><x-el style={p.a.b}>{w}</x-el></p>', '(v) => _setStyle(__e0, v)'],
    ['a condition', '<p><x-el st={p.on() ? "a" : "b"}>{w}</x-el></p>', '(v) => _setAttr(__e0, "st", v)'],
  ])('keeps the setter of the name: %s', (_name, jsx, setter) => {
    expect(emit(jsx).client).toContain(`_afterContent(${setter})`)
  })

  it.each([
    ['a listener: a child may call it while it mounts', '<p><x-el onClick={go}>{w}</x-el></p>', '__ev_click'],
    ['HTML, which is the content', '<p><x-el dangerouslySetInnerHTML={v}>{w}</x-el></p>', '_setHtml'],
    ['the attribute of any other element', '<p><b st={p.a.b}>{w}</b></p>', '"st"'],
  ])('leaves in front: %s', (_name, jsx, attribute) => {
    const { client } = emit(jsx)
    expect(client).not.toContain('_afterContent')
    expect(line(client, attribute)).toBeGreaterThan(-1)
    expect(line(client, attribute)).toBeLessThan(line(client, '_setChild(__e0, w)'))
  })
})
