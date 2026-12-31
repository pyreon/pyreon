// @vitest-environment node
/**
 * Pins what `renderToStream` and `renderToString` write for each late-failure
 * case (#5185) in `fixtures/late-swap.json`, which the real-Chromium test
 * (`late-swap.browser.test.tsx`) parses: the stream runs nowhere but node, so
 * the browser gets its bytes from here. A stale fixture fails this test;
 * regenerate it with `vitest -u` (a file snapshot).
 *
 * Also checked here, before any browser: every stream is balanced markup
 * (each opened element, range and list is closed), and the compiled case goes
 * through the real compiler (`ssrTemplate`), where a template's static
 * opening tags went out before a hole failed.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import { transformSync } from 'esbuild'
import { ErrorBoundary, Fragment, _fuse, _pk, _pp, _rp, h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { _esc, _escSole, _ssr, _ssrDeferred, _ssrNode, _ssrRows, renderToStream, renderToString } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { LATE_SWAP_CASES } from './_late-swap-cases'

/** The compiled case: `Row`'s template has gone out up to `<b title="t">` when its hole rejects. */
const COMPILED_SRC = `
async function Wait() {
  await new Promise((r) => setTimeout(r, 1))
  return <i>w</i>
}
async function Late() {
  await new Promise((r) => setTimeout(r, 2))
  throw new Error('boom')
}
function Row(props) {
  return <div><ul><li><Wait /><b title="t">{props.c}</b></li></ul></div>
}
function App() {
  return (
    <main>
      <h1>before</h1>
      <ErrorBoundary fallback={(e) => <p class="fb">fallback: {e.message}</p>}>
        <Row c={<Late />} />
      </ErrorBoundary>
      <footer>after</footer>
    </main>
  )
}
`

function compiledApp(): () => VNodeChild {
  const out = transformJSX_JS(COMPILED_SRC, 'late.tsx', { ssr: true, ssrTemplate: true })
  expect(out.code).toContain('_ssrDeferred(')
  const lowered = transformSync(out.code.replace(/^import\s+.*$/gm, ''), { loader: 'jsx', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
  const names = ['h', 'Fragment', 'ErrorBoundary', '_pk', '_pp', '_rp', '_fuse', '_ssr', '_ssrNode', '_ssrDeferred', '_esc', '_escSole', '_ssrRows']
  const vals = [h, Fragment, ErrorBoundary, _pk, _pp, _rp, _fuse, _ssr, _ssrNode, _ssrDeferred, _esc, _escSole, _ssrRows]
  // oxlint-disable-next-line no-new-func
  const App = new Function(...names, `${lowered}\nreturn App`)(...vals) as () => VNodeChild

  return App
}

function svgTemplatePage(): VNodeChild {
  const Wait = (async () => {
    await new Promise((r) => setTimeout(r, 1))
    return h('g', null)
  }) as unknown as () => VNodeChild
  const boundary = h(
    ErrorBoundary,
    { fallback: (e: unknown) => h('text', null, `fallback: ${(e as Error).message}`) },
    h(Wait, null),
    h('g', null, h('text', null, () => {
      throw new Error('boom')
    })),
  )

  return _ssrDeferred(() => _ssr(['<main><svg>', '</svg><p>after</p></main>'], _ssrNode(boundary, 's'))) as unknown as VNodeChild
}

async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let html = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html
    html += value
  }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/** The end tags the raw HTML of a case brings, which close nothing. A `</template>` has another name in late content. */
const RAW_END_TAGS = '</template-></script>'

/** The elements, `$` ranges and `<For>` ranges `html` leaves open (the scripts' own text skipped). */
function unbalanced(page: string): string[] {
  const html = page.replace(RAW_END_TAGS, '')
  const open: string[] = []
  const re = /<script[^>]*>[\s\S]*?<\/script>|<!--([\s\S]*?)-->|<\/([a-zA-Z][^\s/>]*)\s*>|<([a-zA-Z][^\s/>]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    const [whole, comment, close, tag] = m
    if (whole.startsWith('<script')) continue
    if (comment !== undefined) {
      if (comment === '$' || comment === 'pyreon-for') open.push(comment)
      else if (comment === '/$') expect(open.pop(), html).toBe('$')
      else if (comment.startsWith('/pyreon-for')) expect(open.pop(), html).toBe('pyreon-for')
    } else if (close !== undefined) {
      expect(open.pop(), html).toBe(close)
    } else if (tag !== undefined && !VOID.has(tag) && !whole.endsWith('/>')) {
      open.push(tag)
    }
  }

  return open
}

const generated: Record<string, { stream: string; string: string }> = {}

describe('late-failure swap fixture (#5185)', () => {
  const cases = [
    ...LATE_SWAP_CASES,
    { name: 'compiled template (ssrTemplate): a hole rejects after its statics went out', page: () => h(compiledApp(), null) },
    {
      // The `</svg>` is a template static, not a streamed element: the swap
      // waits for the shell's end.
      name: 'an <svg> closed by a template static: the swap goes out when the shell ends',
      page: () => h(svgTemplatePage, null),
    },
  ]
  for (const c of cases) {
    it(`${c.name}: balanced stream, the swap present, string mode the fallback`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const stream = await collect(renderToStream(c.page() as never))
      const string = await renderToString(c.page() as never)
      vi.restoreAllMocks()
      // Recorded first: the browser test reads what the renderer writes, balanced or not.
      generated[c.name] = { stream, string }
      expect(unbalanced(stream)).toEqual([])
      expect(stream).toContain('<!--pyreon-l:')
      expect(string).toMatch(/(fallback|outer): boom|class="fb"/)
    })
  }

  // Declared last: a file's tests run in order, so every case has rendered.
  it('the pinned fixture is what the renderer writes now', async () => {
    expect(Object.keys(generated)).toHaveLength(cases.length)
    await expect(`${JSON.stringify(generated, null, 2)}\n`).toMatchFileSnapshot('./fixtures/late-swap.json')
  })
})
