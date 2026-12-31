import { For, Fragment, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _ssr, _ssrMapKeyed, decodeKeyFromMarker, renderToStream, renderToString } from '../index'

// For list SSR carries every item's key in an HTML comment — on the closing
// marker (`<!--/pyreon-for:k0 k1 …-->`) for a leading run of single-element
// rows, and as a per-row `<!--k:KEY-->` marker from the first row of any
// other shape on. The key is user-supplied (derived from `by`) and must not
// be able to break out of EITHER comment form. A naive inline of `-->` would
// terminate the comment and inject arbitrary markup. This suite locks the fix
// for both forms.

// A row that renders TWO nodes cannot be bare, so it takes the per-row form.
const CompRow = () => h(Fragment, null, h('li', null, 'x'), h('li', null, 'y'))
const ROW_FORMS = [
  { name: 'closing-marker key list', row: () => h('li', null, 'x'), re: /<!--\/pyreon-for:([^>]*)-->/ },
  { name: 'per-row marker', row: () => h(CompRow, null), re: /<!--k:([^>]*)-->/ },
] as const

describe('For SSR — key marker safety', () => {
  it('carries a leading run of single-element rows\' keys on the closing marker', async () => {
    type Row = { id: number; label: string }
    const items = signal<Row[]>([
      { id: 1, label: 'a' },
      { id: 2, label: 'b' },
      { id: 3, label: 'c' },
    ])
    const html = await renderToString(
      h(For, {
        each: () => items(),
        by: (r: Row) => r.id,
        children: (r: Row) => h('li', null, r.label),
      }),
    )
    expect(html).toBe('<!--pyreon-for--><li>a</li><li>b</li><li>c</li><!--/pyreon-for:1 2 3-->')
  })

  it('switches to per-row markers from the first row that renders more than one element', async () => {
    type Row = { id: number; comp: boolean }
    const items = signal<Row[]>([
      { id: 1, comp: false },
      { id: 2, comp: true },
      { id: 3, comp: false },
    ])
    const html = await renderToString(
      h(For, {
        each: () => items(),
        by: (r: Row) => r.id,
        children: (r: Row) => (r.comp ? h(CompRow, null) : h('li', null, String(r.id))),
      }),
    )
    // Row 1 is bare (its key on the closing marker); row 2 renders two nodes
    // and starts the marked region; row 3 stays marked even though it is a
    // single element again.
    expect(html).toBe(
      '<!--pyreon-for--><li>1</li><!--k:2--><li>x</li><li>y</li><!--k:3--><li>3</li><!--/pyreon-for:1-->',
    )
  })

  for (const form of ROW_FORMS) {
    it(`prevents comment-breakout via \`-->\` in the key (XSS guard) — ${form.name}`, async () => {
      // Adversarial: a key that would, unsanitized, close the comment and
      // inject a <script> tag.
      const attackKey = '--><script>alert(1)</script><!--'
      type Row = { id: string }
      const items = signal<Row[]>([{ id: attackKey }])
      const html = await renderToString(
        h(For, { each: () => items(), by: (r: Row) => r.id, children: form.row }),
      )

      // The raw attacker string must NOT appear verbatim.
      expect(html).not.toContain('<script>alert(1)</script>')
      const markerMatch = html.match(form.re)
      expect(markerMatch).not.toBeNull()
      // No literal `-` survives inside the encoded key (defense-in-depth
      // against any future HTML-comment parsing quirk).
      expect(markerMatch![1]).not.toMatch(/-/)
    })

    it(`URL-encodes keys with special chars safely — ${form.name}`, async () => {
      type Row = { id: string }
      const items = signal<Row[]>([{ id: 'a&b=c d' }])
      const html = await renderToString(
        h(For, { each: () => items(), by: (r: Row) => r.id, children: form.row }),
      )

      const marker = html.match(form.re)
      expect(marker).not.toBeNull()
      // `&`, `=`, ` `, and `-` all URL-encoded — the space in particular, since
      // it separates keys in the closing-marker list.
      expect(marker![1]).toBe('a%26b%3Dc%20d')
      // decodeKeyFromMarker round-trips back to the original string.
      expect(decodeKeyFromMarker(marker![1]!)).toBe('a&b=c d')
    })
  }

  it('decodeKeyFromMarker round-trips adversarial keys', () => {
    // Directly round-trip the adversarial case that motivated the fix.
    const attackKey = '--><script>alert(1)</script><!--'
    // Produce what SSR would emit (safeKeyForMarker is private; use
    // the inverse on a value we know was encoded from it).
    const encoded = encodeURIComponent(attackKey).replace(/-/g, '%2D')
    expect(decodeKeyFromMarker(encoded)).toBe(attackKey)
  })

  describe('a keyed .map()', () => {
    const page = (keys: unknown[]) => renderToString(h('ul', null, () => keys.map((key) => h('li', { key: key as string }, 'x'))))

    it('has its keys in the page like a <For>, without the rows that show nothing', async () => {
      expect(await page([1, 'a b', ''])).toBe('<ul><!--pyreon-for--><li>x</li><li>x</li><li>x</li><!--/pyreon-for:1 a%20b --></ul>')
      expect(await renderToString(h('ul', null, () => [null, h('li', { key: 1 }, 'x'), false]))).toBe(
        '<ul><!--pyreon-for--><li>x</li><!--/pyreon-for:1--></ul>',
      )
      expect(await renderToString(h('ul', null, h('li', null, 'a'), () => [h(CompRow, { key: 1 })]))).toBe(
        '<ul><li>a</li><!--$--><!--pyreon-for--><!--k:1--><li>x</li><li>y</li><!--/pyreon-for--><!--/$--></ul>',
      )
    })

    it('keeps a key from ending the comment', async () => {
      const html = await page(['--><script>alert(1)</script><!--'])
      expect(html).not.toContain('<script>')
      expect(html.match(/-->/g)).toHaveLength(2)
    })

    it('has none when a key is no text or number, or a row has none', async () => {
      for (const keys of [[1, { a: 1 }], [1, null], [undefined], [1, true], [Symbol('a')]]) {
        expect(await page(keys)).toBe(`<ul>${'<li>x</li>'.repeat(keys.length)}</ul>`)
      }
      expect(await renderToString(h('ul', null, () => [h('li', { key: 1 }, 'x'), 'text']))).toBe('<ul><li>x</li>text</ul>')
      expect(await renderToString(h('ul', null, () => []))).toBe('<ul></ul>')
    })

    it('has none as a plain value: the browser does not keep it by key', async () => {
      expect(await renderToString(h('ul', null, [h('li', { key: 1 }, 'x'), h('li', { key: 2 }, 'x')]))).toBe('<ul><li>x</li><li>x</li></ul>')
    })

    it('waits for the rows that load', async () => {
      const Late = async (props: { n: number }) => {
        await Promise.resolve()

        return h('li', null, props.n)
      }
      expect(await renderToString(h('ul', null, () => [1, 2].map((n) => h(Late as never, { key: n, n } as never))))).toMatch(
        /^<ul><!--pyreon-for-->.*<li>1<\/li>.*<li>2<\/li>.*<!--\/pyreon-for.*--><\/ul>$/,
      )
    })
  })

  // What the compiler writes for `{items().map((item) => <li key={item.id}>…</li>)}`.
  describe('a compiled keyed .map()', () => {
    const li = (text: string) => _ssr(['<li>', '</li>'], text)
    const htmlOf = async (rows: ReturnType<typeof _ssrMapKeyed>) => (await rows).value

    it('has its keys in the page like the same list without the compiler', async () => {
      const ids = ['a', 'b-c', 'd e']
      const compiled = await htmlOf(_ssrMapKeyed(ids, (id) => id, (id) => li(id)))
      expect(compiled).toBe('<!--pyreon-for--><li>a</li><li>b-c</li><li>d e</li><!--/pyreon-for:a b-c d%20e-->')
      expect(`<ul>${compiled}</ul>`).toBe(await renderToString(h('ul', null, () => ids.map((id) => h('li', { key: id }, id)))))
    })

    it('gives the key and the row what map() gives', async () => {
      const seen: unknown[] = []
      const list = ['x', 'y']
      const html = await htmlOf(
        _ssrMapKeyed(
          list,
          (item, index, all) => {
            seen.push(['key', item, index, all === list])

            return index
          },
          (item, index, all) => {
            seen.push(['row', item, index, all === list])

            // A row whose holes are all text is a plain string.
            return `<li>${item}</li>`
          },
        ),
      )
      expect(html).toBe('<!--pyreon-for--><li>x</li><li>y</li><!--/pyreon-for:0 1-->')
      expect(seen).toEqual([['key', 'x', 0, true], ['row', 'x', 0, true], ['key', 'y', 1, true], ['row', 'y', 1, true]])
    })

    it('waits for the rows that load, and each keeps its own key', async () => {
      const late = async (text: string) => {
        await Promise.resolve()

        return li(text)
      }
      const rows = _ssrMapKeyed([1, 2, 3], (n) => `k${n}`, (n) => (n === 2 ? late('late') : li(`${n}`)))
      expect(rows).toBeInstanceOf(Promise)
      expect(await htmlOf(rows)).toBe('<!--pyreon-for--><li>1</li><li>late</li><li>3</li><!--/pyreon-for:k1 k2 k3-->')
    })

    it('has none when it is empty, or when a key is no text or number', async () => {
      expect(await htmlOf(_ssrMapKeyed([], () => 1, () => li('x')))).toBe('')
      expect(await htmlOf(_ssrMapKeyed([1, 2], (n) => (n === 2 ? undefined : n), (n) => li(`${n}`)))).toBe('<li>1</li><li>2</li>')
    })
  })

  it('half of a surrogate pair in a key does not stop the page', async () => {
    const row = (key: string) => h('li', null, key.length)
    expect(await renderToString(h(For<string>, { each: ['a\uD800', '\u{1F600}'], by: (key) => key, children: row }))).toBe(
      '<!--pyreon-for--><li>2</li><li>2</li><!--/pyreon-for:a%EF%BF%BD %F0%9F%98%80-->',
    )
  })

  describe('component rows', () => {
    const Single = (p: { n: number }) => h('li', null, `c${p.n}`)
    const Wrapper = (p: { n: number }) => h(Single, p)
    const Multi = () => h(Fragment, null, h('li', null, 'a'), h('li', null, 'b'))
    const Reactive = (p: { n: number }) => () => h('li', null, `r${p.n}`)
    const render = (children: (n: number) => unknown) =>
      renderToString(h(For, { each: () => [1, 2], by: (n: number) => n, children } as never))
    const stream = async (children: (n: number) => unknown) => {
      const reader = renderToStream(
        h(For, { each: () => [1, 2], by: (n: number) => n, children } as never),
      ).pipeThrough(new TextDecoderStream()).getReader()
      let out = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return out
        out += typeof value === 'string' ? value : new TextDecoder().decode(value)
      }
    }

    it('a component rendering one element is bare — also through a wrapper component', async () => {
      expect(await render((n) => h(Single, { n }))).toBe(
        '<!--pyreon-for--><li>c1</li><li>c2</li><!--/pyreon-for:1 2-->',
      )
      expect(await render((n) => h(Wrapper, { n }))).toBe(
        '<!--pyreon-for--><li>c1</li><li>c2</li><!--/pyreon-for:1 2-->',
      )
    })

    it('a component rendering several nodes, or an accessor, keeps per-row markers', async () => {
      expect(await render(() => h(Multi, null))).toContain('<!--k:1-->')
      // The documented reactive-conditional return: its first node can be
      // replaced on the client, so it must never be a bare row.
      expect(await render((n) => h(Reactive, { n }))).toContain('<!--k:1-->')
    })

    it('stream and string renderers emit identical bytes for every component shape', async () => {
      for (const children of [
        (n: number) => h(Single, { n }),
        (n: number) => h(Wrapper, { n }),
        () => h(Multi, null),
        (n: number) => h(Reactive, { n }),
        (n: number) => (n === 1 ? h(Single, { n }) : h(Multi, null)),
      ]) {
        expect(await stream(children)).toBe(await render(children))
      }
    })
  })
})
