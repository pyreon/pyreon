/**
 * SSR hot-path optimization locks (the bench-ssr.ts profiling campaign).
 *
 * Each optimization is a behavior-equivalent rewrite; these specs lock the
 * EDGE cases of the new implementations so a future change can't silently
 * narrow them — most critically the comment-safety contract of the
 * `safeKeyForMarker` fast paths (a `--` reaching markup inside
 * `<!--k:KEY-->` would break out of the comment).
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'node:fs'
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { createContext, For, Fragment, h, provide, useContext } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import { describe, expect, it, vi } from 'vitest'
import { _esc, _escSole, _ssr, decodeKeyFromMarker, renderToStream, renderToString } from '../index'
import { isBlank } from '../place'

async function render(node: unknown): Promise<string> {
  return (await renderToString(node as never)) as string
}

const stream = (node: VNode): Promise<string> => new Response(renderToStream(node)).text()

describe('escapeHtml — charCode-scan dirty path', () => {
  it('escapes all five entities, mixed with clean runs', async () => {
    const html = await render(h('p', null, `a<b>&"c'd & <script>`))
    expect(html).toBe('<p>a&lt;b&gt;&amp;&quot;c&#39;d &amp; &lt;script&gt;</p>')
  })

  it('entity-only and entity-at-edges strings', async () => {
    expect(await render(h('i', null, '&'))).toBe('<i>&amp;</i>')
    expect(await render(h('i', null, '<<>>'))).toBe('<i>&lt;&lt;&gt;&gt;</i>')
    expect(await render(h('i', null, '<x'))).toBe('<i>&lt;x</i>')
    expect(await render(h('i', null, 'x>'))).toBe('<i>x&gt;</i>')
  })

  it('clean strings (incl. unicode) pass through verbatim', async () => {
    expect(await render(h('i', null, 'čeština — emoji 🔥 ok'))).toBe('<i>čeština — emoji 🔥 ok</i>')
  })

  it('attribute values escape identically', async () => {
    const html = await render(h('div', { title: `a"b<c>&'` }))
    expect(html).toBe('<div title="a&quot;b&lt;c&gt;&amp;&#39;"></div>')
  })
})

describe('safeKeyForMarker — fast paths keep the comment-safety contract', () => {
  const list = (keys: unknown[]) =>
    h(For as never, {
      each: () => keys,
      by: (k: unknown) => k,
      children: (k: unknown) => h('li', null, String(k)),
    } as never)

  it('numeric keys (incl. negative + float + exponent) emit verbatim — never form --', async () => {
    const html = await render(h('ul', null, list([0, -5, 1.5, 1e-7])))
    // Single-element rows carry their keys on the closing marker, space-separated.
    expect(html).toContain('<!--/pyreon-for:0 -5 1.5 1e-7-->')
  })

  it('simple word keys emit verbatim and roundtrip through decodeKeyFromMarker', async () => {
    const html = await render(h('ul', null, list(['abc', 'a_b.c:d', 'ID42'])))
    expect(html).toContain('<!--/pyreon-for:abc a_b.c:d ID42-->')
    expect(decodeKeyFromMarker('a_b.c:d')).toBe('a_b.c:d')
  })

  it('SECURITY: dash-bearing keys still encode — a `-->` payload can NEVER close the comment early', async () => {
    const evil = 'x--><script>alert(1)</script>'
    const html = await render(h('ul', null, list([evil, 'a--b', 'uuid-550e-8400'])))
    // No raw early-closing sequence from the key payload:
    expect(html).not.toContain('--><script>')
    // The dashes are %2D-encoded so `-->` is structurally impossible:
    expect(html).toContain('%2D%2D%3E')
    expect(html).toContain(' a%2D%2Db uuid%2D550e%2D8400-->')
    // And the encoding roundtrips:
    expect(decodeKeyFromMarker('a%2D%2Db')).toBe('a--b')
    expect(decodeKeyFromMarker('x%2D%2D%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E')).toBe(evil)
  })

  it('percent signs are not in the fast path (would corrupt decode)', async () => {
    const html = await render(h('ul', null, list(['50%off'])))
    expect(html).toContain('<!--/pyreon-for:50%25off-->')
    expect(decodeKeyFromMarker('50%25off')).toBe('50%off')
  })
})

describe('isVoidElement — no-allocation probe keeps mixed-case support', () => {
  it('lowercase void tags self-close', async () => {
    expect(await render(h('br', null))).toBe('<br />')
    expect(await render(h('img', { src: '/x.png', alt: '' }))).toBe('<img src="/x.png" alt="" />')
  })

  it('mixed-case void tags (h() callers) still resolve via the fallback', async () => {
    expect(await render(h('BR' as never, null))).toBe('<BR />')
  })

  it('non-void lowercase tags get a closing tag', async () => {
    expect(await render(h('div', null))).toBe('<div></div>')
  })
})

describe('toAttrName memo + renderPropSkipped charCode probe', () => {
  it('camelCase fallback kebabs consistently across repeated renders (memo identity)', async () => {
    const a = await render(h('div', { dataTestId: 'x' } as never))
    const b = await render(h('div', { dataTestId: 'y' } as never))
    expect(a).toBe('<div datatestid="x"></div>')
    expect(b).toBe('<div datatestid="y"></div>')
  })

  it('boolean-true props emit the bare (pre-escaped) attr name', async () => {
    expect(await render(h('input', { disabled: true }))).toBe('<input disabled />')
  })

  it('on[A-Z] event props are skipped; on-prefixed NON-events are kept', async () => {
    const html = await render(
      h('button', { onClick: () => {}, once: 'x', onyx: 'y' } as never),
    )
    expect(html).not.toContain('onClick')
    expect(html).toContain('once="x"')
    expect(html).toContain('onyx="y"')
  })
})

/** Every lookup in an `AsyncLocalStorage` while `render` runs. */
async function lookups(render: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(AsyncLocalStorage.prototype, 'getStore')
  try {
    await render()

    return spy.mock.calls.length
  } finally {
    spy.mockRestore()
  }
}

describe('a component looks the request up once', () => {
  const Row: ComponentFn = () => 'x'
  const rows = (n: number): VNode => h(Fragment, null, ...Array.from({ length: n }, () => h(Row, null)))

  // On a page of small components a lookup is a good part of what each one costs.
  it('in a string', async () => {
    const [few, many] = [await lookups(() => render(rows(10))), await lookups(() => render(rows(110)))]
    expect((many - few) / 100).toBe(1)
  })

  it('in a stream once more, because it may have waited', async () => {
    const [few, many] = [await lookups(() => stream(rows(10))), await lookups(() => stream(rows(110)))]
    expect((many - few) / 100).toBe(2)
  })
})

describe('what a component provides ends with it', () => {
  const Theme = createContext('light')
  const Shown: ComponentFn = () => h('i', null, useContext(Theme))
  const Dark: ComponentFn = (props) => {
    provide(Theme, 'dim')
    provide(Theme, 'dark')

    return props.children as VNodeChild
  }
  const Later = (async () => h(Shown, null)) as unknown as ComponentFn
  const around = (inside: VNodeChild): VNode => h('p', null, h(Shown, null), h(Dark, null, inside), h(Shown, null))
  const shown = (html: string): string[] => [...html.matchAll(/<i>(\w+)<\/i>/g)].map((m) => m[1]!)

  it.each([
    ['at once', h(Shown, null)],
    ['after a wait', h(Later, null)],
  ])('%s', async (_, inside) => {
    expect(shown(await render(around(inside)))).toEqual(['light', 'dark', 'light'])
    expect(shown(await stream(around(inside)))).toEqual(['light', 'dark', 'light'])
  })
})

it('what a component provided before it threw does not reach the hole behind it', async () => {
  const Theme = createContext('light')
  const seen: string[] = []
  const Reader: ComponentFn = () => {
    seen.push(useContext(Theme))

    return null
  }
  const Bad: ComponentFn = () => {
    provide(Theme, 'dark')
    throw new Error('bad')
  }
  // Every hole is rendered before the template throws the error on.
  const Page: ComponentFn = () =>
    _ssr(['<p>', '', '</p>'], _esc(h(Bad, null)), _esc(h(Reader, null))) as unknown as VNodeChild
  await expect(render(h(Page, null))).rejects.toThrow('bad')
  expect(seen).toEqual(['light'])
})

describe('a compiled element in the body of a computed', () => {
  const Theme = createContext('light')
  const Shown: ComponentFn = () => useContext(Theme)
  const Dark: ComponentFn = (props) => {
    provide(Theme, 'dark')

    return props.children as VNodeChild
  }
  /** `hole` is evaluated in a computed that was created above `Dark` and is read below it. */
  const page = (hole: () => unknown): Promise<string> => {
    const App: ComponentFn = () => {
      const element = computed(() => _ssr(['<p>', '</p>'], hole()))

      return h(Dark, null, h('div', null, () => element() as unknown as VNode))
    }

    return render(h(App, null))
  }

  it('renders its components where it is read, as a browser mounts them', async () => {
    expect(await page(() => _esc(h(Shown, null)))).toBe('<div><p>dark</p></div>')
    expect(await page(() => _escSole(h(Shown, null)))).toBe('<div><p>dark</p></div>')
  })

  it('keeps the markers of an accessor that has siblings, and only those', async () => {
    expect(await page(() => _esc(() => 'x'))).toBe('<div><p><!--$-->x<!--/$--></p></div>')
    expect(await page(() => _escSole(() => 'x'))).toBe('<div><p>x</p></div>')
  })
})

it('blank are the characters that HTML calls whitespace, and no others', () => {
  const blank = Array.from({ length: 0x3001 }, (_, code) => code).filter((code) => isBlank(String.fromCharCode(code)))
  expect(blank).toEqual([9, 10, 12, 13, 32])
  expect([isBlank(''), isBlank(' \n '), isBlank(' x')]).toEqual([true, true, false])
})

describe('the only child of an element is an accessor that gives text', () => {
  const cell = async (value: unknown): Promise<string> => {
    const Cell: ComponentFn = () => _ssr(['<td>', '</td>'], _escSole(() => value)) as unknown as VNodeChild

    return render(h(Cell, null))
  }

  it('escapes it, and writes no markers', async () => {
    expect(await cell('<b> & "c"')).toBe('<td>&lt;b&gt; &amp; &quot;c&quot;</td>')
    expect(await cell('')).toBe('<td></td>')
    expect(await cell(0)).toBe('<td>0</td>')
    expect(await cell(Number.NaN)).toBe('<td>NaN</td>')
  })
})

/**
 * A closure over an argument moves the arguments of its function to the heap at
 * every call, also when the branch with the closure is not taken. These run for
 * every text of a page, where that is a good part of the work.
 */
describe('what runs for every text and every node holds no closure over its arguments', () => {
  const source = readFileSync(new URL('../index.ts', import.meta.url), 'utf8')
  const body = (name: string): string => {
    const from = source.search(new RegExp(`^(?:export )?function ${name}\\(`, 'm'))
    expect(from, name).toBeGreaterThan(-1)

    const code = source.slice(source.indexOf('{\n', from), source.indexOf('\n}\n', from))

    // Comments and types write an arrow too.
    return code.replace(/\/\/.*/g, '').replace(/ as \(\) => \w+/g, '')
  }

  it.each(['_esc', '_escSole', 'renderHole', 'renderHoleValue'])('%s', (name) => {
    expect(body(name)).not.toContain('=>')
  })

  it('renderNode, but for what waits', () => {
    // `before` is a constant of the block that waits, and `x` an argument of its own.
    const closures = [...body('renderNode').matchAll(/\([\w, ]*\) => .*/g)].map((m) => m[0])
    expect(closures).toEqual(['(x) => x.value))', '() => before, renderNode)'])
  })
})
