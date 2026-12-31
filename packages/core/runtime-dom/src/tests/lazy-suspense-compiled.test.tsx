// @vitest-environment node
/**
 * `lazy()` inside `<Suspense>` through the COMPILED SSR path (`ssrTemplate`),
 * which renders the Suspense hole via `_ssrNode` / `StreamHole` rather than an
 * h() vnode. Both renderers must wait for the still-loading chunk there too,
 * and the output must stay byte-identical to the h() page.
 */
import { transformSync } from 'esbuild'
import { transformJSX_JS } from '@pyreon/compiler'
import type { ComponentFn } from '@pyreon/core'
import { Fragment, Suspense, _fuse, _pk, _pp, _rp, h, lazy } from '@pyreon/core'
import {
  _esc,
  _escSole,
  _ssr,
  _ssrDeferred,
  _ssrNode,
  _ssrRows,
  renderToStream,
  renderToString,
} from '@pyreon/runtime-server'

const SRC = `
function Node(props) {
  return (
    <div class="page">
      <h1>Title</h1>
      <Suspense fallback={<p class="fb">loading</p>}>
        <Lazy who={props.who} />
      </Suspense>
      <footer>f</footer>
    </div>
  )
}
`

const Quote: ComponentFn<{ who: string }> = (p) => h('p', { class: 'q' }, `quote:${p.who}`)
const makeLazy = () =>
  lazy<{ who: string }>(() => new Promise((r) => setTimeout(() => r({ default: Quote }), 20)))

// The `examples/fixtures/playground` /primitives shape: the Suspense child is an ACCESSOR
// that renders a plain ELEMENT until a flag flips. With `ssrTemplate` that
// element lowers to `_ssr(...)`, a RawHtml object with no `type` — the Suspense
// wait-for-lazy probe must treat it as "not a lazy", not crash on it.
const SRC_ELEMENT_CHILD = `
function Node(props) {
  return (
    <div class="page">
      <Suspense fallback={<p class="fb">loading</p>}>
        {() => (props.show ? <Lazy who={props.who} /> : <p class="idle">idle</p>)}
      </Suspense>
    </div>
  )
}
`

function compile(
  ssrTemplate: boolean,
  Lazy: unknown,
  src: string = SRC,
): (p: { who: string; show?: boolean }) => unknown {
  const out = transformJSX_JS(src, 'page.tsx', { ssr: true, ssrTemplate })
  const lowered = transformSync(out.code.replace(/^import\s+.*$/gm, ''), {
    loader: 'jsx',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const names = ['h', 'Fragment', 'Suspense', '_pk', '_pp', '_rp', '_fuse', '_ssr', '_ssrNode', '_ssrDeferred', '_esc', '_escSole', '_ssrRows', 'Lazy']
  const vals = [h, Fragment, Suspense, _pk, _pp, _rp, _fuse, _ssr, _ssrNode, _ssrDeferred, _esc, _escSole, _ssrRows, Lazy]
  // oxlint-disable-next-line no-new-func
  return new Function(...names, `${lowered}\nreturn Node`)(...vals)
}

async function read(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const r = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { value, done } = await r.read()
    if (done) return out
    out += value
  }
}

describe('lazy() inside Suspense — compiled SSR path', () => {
  it('the emit takes the template path (premise)', () => {
    const { code } = transformJSX_JS(SRC, 'page.tsx', { ssr: true, ssrTemplate: true })
    expect(code).toContain('_ssrNode(')
  })

  for (const ssrTemplate of [true, false]) {
    it(`stream: the swap template carries the lazy content (ssrTemplate=${ssrTemplate})`, async () => {
      const Page = compile(ssrTemplate, makeLazy())
      const html = await read(renderToStream(h(Page as never, { who: 'c' })))
      expect(html).toContain('<p class="fb">loading</p>')
      expect(html).toMatch(/<template id="pyreon-t-0"><!--\$--><p class="q">quote:c<\/p><!--\/\$--><\/template>/)
    })

    it(`string: renders the lazy content, not the fallback (ssrTemplate=${ssrTemplate})`, async () => {
      const Page = compile(ssrTemplate, makeLazy())
      const html = await renderToString(h(Page as never, { who: 'd' }))
      expect(html).toContain('quote:d')
      expect(html).not.toContain('loading')
    })
  }

  it('compiled and h() pages produce byte-identical output', async () => {
    const compiled = await renderToString(h(compile(true, makeLazy()) as never, { who: 'e' }))
    const plain = await renderToString(h(compile(false, makeLazy()) as never, { who: 'e' }))
    expect(compiled).toBe(plain)
    const cs = await read(renderToStream(h(compile(true, makeLazy()) as never, { who: 'e' })))
    const ps = await read(renderToStream(h(compile(false, makeLazy()) as never, { who: 'e' })))
    expect(cs).toBe(ps)
  })

  describe('an ELEMENT (not a lazy) as the Suspense child', () => {
    for (const ssrTemplate of [true, false]) {
      it(`string: renders the element, no crash (ssrTemplate=${ssrTemplate})`, async () => {
        const Page = compile(ssrTemplate, makeLazy(), SRC_ELEMENT_CHILD)
        const html = await renderToString(h(Page as never, { who: 'f', show: false }))
        expect(html).toContain('<p class="idle">idle</p>')
        expect(html).not.toContain('loading')
      })

      it(`stream: renders the element, no crash (ssrTemplate=${ssrTemplate})`, async () => {
        const Page = compile(ssrTemplate, makeLazy(), SRC_ELEMENT_CHILD)
        const html = await read(renderToStream(h(Page as never, { who: 'g', show: false })))
        expect(html).toContain('<p class="idle">idle</p>')
      })

      it(`string: the same accessor still WAITS once it yields the lazy (ssrTemplate=${ssrTemplate})`, async () => {
        const Page = compile(ssrTemplate, makeLazy(), SRC_ELEMENT_CHILD)
        const html = await renderToString(h(Page as never, { who: 'h', show: true }))
        expect(html).toContain('quote:h')
        expect(html).not.toContain('loading')
      })
    }
  })
})
