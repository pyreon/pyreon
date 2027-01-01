// @vitest-environment node
/**
 * Pins what `renderToStream` and `renderToString` write for a `<Suspense>` in each
 * kind of parent (`_stream-places.ts`) in `fixtures/stream-places.json`: the stream
 * runs nowhere but node, so the real-Chromium test
 * (`hydrate-stream-places.browser.test.ts`) gets its bytes from here. A stale
 * fixture fails this test; regenerate it with `vitest -u` (a file snapshot).
 *
 * Also checked here: the compiled page (`ssrTemplate`) writes the same bytes, and
 * an element that is closed to the parser goes out as in string mode.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import { Fragment, Suspense, _fuse, _pk, _pp, _rp, h } from '@pyreon/core'
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { _esc, _escSole, _ssr, _ssrDeferred, _ssrNode, _ssrRows, renderToStream, renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Boundary } from './_stream-places'
import { CLOSED_PLACES, failedBoundary, fallbackBoundary, lateBoundary, MORE_PLACES, OPEN_PLACES, placePage } from './_stream-places'

type Place = (boundary: Boundary) => VNodeChild

async function streamed(node: VNodeChild): Promise<string> {
  let html = ''
  const reader = renderToStream(node as never).pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html
    html += value
  }
}

const string = (node: VNodeChild): Promise<string> => renderToString(node as never)

/** The page as an author writes it. Each boundary is a `<B n={…} />`, and the pairs are collected in `boundaries`. */
function sourceOf(node: VNodeChild, boundaries: VNodeChild[]): string {
  if (Array.isArray(node)) return node.map((child) => sourceOf(child as VNodeChild, boundaries)).join('')
  if (typeof node === 'string') return `{${JSON.stringify(node)}}`
  const { type, props, children } = node as VNode
  if (type === Suspense) return `{pair(${boundaries.push(node) - 1})}`
  const attributes = Object.entries(props).map(([name, value]) => ` ${name}={${JSON.stringify(value)}}`)

  return `<${String(type)}${attributes.join('')}>${sourceOf(children as VNodeChild, boundaries)}</${String(type)}>`
}

/** `Page` of `source` through the real compiler, with the server's templates. `scope` holds the names the source uses. */
function compiled(source: string, scope: Record<string, unknown> = {}): ComponentFn<Record<string, unknown>> {
  const out = transformJSX_JS(source, 'page.tsx', { ssr: true, ssrTemplate: true })
  expect(out.code).toContain('_ssr(')
  const lowered = transformSync(out.code.replace(/^import\s+.*$/gm, ''), { loader: 'jsx', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
  const all = { h, Fragment, Suspense, _pk, _pp, _rp, _fuse, _ssr, _ssrNode, _ssrDeferred, _esc, _escSole, _ssrRows, ...scope }

  // oxlint-disable-next-line no-new-func
  return new Function(...Object.keys(all), `${lowered}\nreturn Page`)(...Object.values(all)) as ComponentFn<Record<string, unknown>>
}

/** The page of `node`, compiled. */
function compiledPage(node: VNodeChild): VNodeChild {
  const boundaries: VNodeChild[] = []
  const source = sourceOf(node, boundaries).replace(/\{pair\((\d+)\)\}/g, '<Suspense fallback={waits[$1]}><Late n={$1} /></Suspense>')
  const waits = boundaries.map((boundary) => (boundary as VNode).props.fallback)
  const Late = (props: { n: number }): unknown => {
    const late = (boundaries[props.n] as VNode).children[0] as VNode

    return (late.type as (props: object) => unknown)({})
  }

  return h(compiled(`const Page = () => ${source}`, { waits, Late }), null)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a late boundary in an element that takes elements', () => {
  for (const [name, place] of Object.entries({ ...OPEN_PLACES, ...MORE_PLACES })) {
    it(`${name}: the fallback goes out in the range of the boundary`, async () => {
      const html = await streamed(placePage(place, lateBoundary))
      expect(html).toMatch(/<!--\$--><template id="pyreon-s-0"><\/template>/)
      expect(html).toContain('__NS("pyreon-s-0","pyreon-t-0"')
      // Nothing that came for the stream alone is an element of the page.
      expect(html).not.toMatch(/<div id="pyreon-s-/)
    })
  }

  for (const [name, place] of Object.entries(OPEN_PLACES)) {
    it(`${name}: the compiled page writes the same`, async () => {
      expect(await streamed(compiledPage(placePage(place, lateBoundary)))).toBe(await streamed(placePage(place, lateBoundary)))
    })
  }
})

describe('a boundary in an element that is closed to the parser', () => {
  for (const [name, place] of Object.entries(CLOSED_PLACES)) {
    it(`${name}: the element goes out complete, as in string mode`, async () => {
      const expected = await string(placePage(place, lateBoundary))
      expect(expected).toContain('late')
      expect(await streamed(placePage(place, lateBoundary))).toBe(expected)
      expect(await streamed(compiledPage(placePage(place, lateBoundary)))).toBe(expected)
      expect(await string(compiledPage(placePage(place, lateBoundary)))).toBe(expected)
    })

    it(`${name}: a failed boundary shows its fallback there`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const expected = await string(placePage(place, fallbackBoundary))
      expect(expected).toContain('wait')
      expect(await streamed(placePage(place, failedBoundary))).toBe(expected)
    })
  }

  for (const name of ['title', 'title, between texts', 'textarea']) {
    it(`${name}: no comment is written into the text`, async () => {
      const html = await string(placePage(CLOSED_PLACES[name]!, lateBoundary))
      expect(/<(title|textarea)>([^<]*)<\/\1>/.exec(html)?.[2]).toMatch(/^(before )?late( behind)?$/)
    })
  }
})

describe.each(['title', 'textarea'])('an expression in a compiled <%s>', (tag) => {
  const Late = (async () => {
    await new Promise((resolve) => setTimeout(resolve, 1))

    return 'late'
  }) as unknown as ComponentFn
  const VALUES: Record<string, () => VNodeChild> = {
    'an async component': () => h(Late, null),
    'a boundary': () => lateBoundary('late', 'wait'),
    'a list': () => [() => 'la', h(Fragment, null, () => 'te')],
  }
  const Page = compiled(`const Page = (props) => <main><${tag}>{props.value}</${tag}><p>{props.value}</p></main>`)

  for (const [name, value] of Object.entries(VALUES)) {
    it(`${name}: its text, and no comment`, async () => {
      const page = (): VNodeChild => h(Page, { value: value() })
      for (const html of [await string(page()), await streamed(page())]) expect(html).toContain(`<${tag}>late</${tag}>`)
      // Elsewhere the comments are there, for hydration.
      expect(await string(page())).toMatch(/<p>.*<!--\$.*<\/p>/)
    })
  }
})

it('the pinned pages are what the renderer writes now', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const pinned: Record<string, { stream: string; string: string; failed: string; fallback: string }> = {}
  const places: Record<string, Place> = { ...OPEN_PLACES, ...CLOSED_PLACES, ...MORE_PLACES }
  for (const [name, place] of Object.entries(places)) {
    pinned[name] = {
      stream: await streamed(placePage(place, lateBoundary)),
      string: await string(placePage(place, lateBoundary)),
      failed: await streamed(placePage(place, failedBoundary)),
      fallback: await string(placePage(place, fallbackBoundary)),
    }
  }
  await expect(`${JSON.stringify(pinned, null, 2)}\n`).toMatchFileSnapshot('./fixtures/stream-places.json')
})
