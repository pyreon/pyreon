/**
 * Shared cases for #5185's late-failure swap: a streamed `<ErrorBoundary>`
 * is released at a real wait of the shell (an async child), then one of its
 * children throws from a JSX expression inside elements that already went
 * out. The stream closes what it opened, writes the boundary's range closed,
 * and a script replaces the range with the fallback once it can run as HTML.
 *
 * `late-swap-fixture.test.ts` (node) renders each page with `renderToStream`
 * and `renderToString` and pins both in `fixtures/late-swap.json`;
 * `late-swap.browser.test.tsx` (real Chromium) parses the stream (its scripts
 * run), requires exactly the string-mode document, and hydrates it.
 */
import { ErrorBoundary, For, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'

export interface LateSwapCase {
  name: string
  page: () => VNodeChild
  /**
   * The issue tracking a hydration gap this page has in string mode too (the
   * swapped document must still hydrate exactly as the string-mode one does).
   */
  hydrationGap?: number
}

const boom = (): never => {
  throw new Error('boom')
}

/** An async child: the shell's real wait, where the boundary is released. */
function waits(render: () => VNodeChild): ComponentFn {
  const Waits = async (): Promise<VNodeChild> => {
    await new Promise((r) => setTimeout(r, 1))
    return render()
  }

  return Waits as unknown as ComponentFn
}

const Wait = waits(() => h('i', null, 'w'))
const fallback = (err: unknown): VNodeChild => h('p', { class: 'fb' }, `fallback: ${(err as Error).message}`)

const boundary = (fb: (err: unknown) => VNodeChild, ...children: VNodeChild[]): VNodeChild =>
  h(ErrorBoundary, { fallback: fb }, ...children)

const page = (...body: VNodeChild[]): VNodeChild =>
  h('main', null, h('h1', null, 'before'), ...body, h('footer', null, 'after'))

export const LATE_SWAP_CASES: LateSwapCase[] = [
  {
    name: 'void elements before the throw',
    page: () =>
      page(
        boundary(
          fallback,
          h(Wait, null),
          h('section', null, h('img', { src: 'a.png', alt: '' }), h('input', { value: 'x' }), h('br', null), h('b', null, () => boom())),
        ),
      ),
  },
  {
    name: 'elements nested several deep',
    page: () =>
      page(
        boundary(
          fallback,
          h(Wait, null),
          h('div', null, h('ul', null, h('li', null, h('span', null, h('em', null, 'x', () => boom()))))),
        ),
      ),
  },
  {
    name: 'an attribute expression',
    page: () =>
      page(boundary(fallback, h(Wait, null), h('div', null, h('p', { class: () => boom() }, 'x')))),
  },
  {
    name: 'inside a <table>',
    page: () =>
      page(
        h(
          'table',
          null,
          h(
            'tbody',
            null,
            boundary(
              (err) => h('tr', null, h('td', null, `fallback: ${(err as Error).message}`)),
              h(waits(() => h('tr', null, h('td', null, 'w'))), null),
              h('tr', null, h('td', null, 'ok'), h('td', null, () => boom())),
            ),
          ),
        ),
      ),
  },
  {
    // The parser puts the rows, and the range's closing comment, in a
    // `<tbody>` it inserts; the opening comment stays in the `<table>`.
    name: 'rows straight in a <table> (the parser inserts the <tbody>)',
    // Hydrating rows straight in a `<table>` mismatches in string mode too.
    hydrationGap: 5284,
    page: () =>
      page(
        h(
          'table',
          null,
          boundary(
            (err) => h('tr', null, h('td', null, `fallback: ${(err as Error).message}`)),
            h(waits(() => h('tr', null, h('td', null, 'w'))), null),
            h('tr', null, h('td', null, 'ok'), h('td', null, () => boom())),
          ),
        ),
      ),
  },
  {
    name: 'rows in a <table> after its <caption> and <colgroup> (the parser inserts the <tbody>)',
    // Hydrating rows straight in a `<table>` mismatches in string mode too.
    hydrationGap: 5284,
    page: () =>
      page(
        h(
          'table',
          null,
          h('caption', null, 'cap'),
          h('colgroup', null, h('col', null)),
          boundary(
            (err) => h('tr', null, h('td', null, `fallback: ${(err as Error).message}`)),
            h(waits(() => h('tr', null, h('td', null, 'w'))), null),
            h('tr', null, h('td', null, () => boom())),
          ),
        ),
      ),
  },
  {
    name: 'rows in a <table> after its <thead> (the parser inserts the <tbody>)',
    // Hydrating rows straight in a `<table>` mismatches in string mode too.
    hydrationGap: 5284,
    page: () =>
      page(
        h(
          'table',
          null,
          h('thead', null, h('tr', null, h('th', null, 'head'))),
          boundary(
            (err) => h('tr', null, h('td', null, `fallback: ${(err as Error).message}`)),
            h(waits(() => h('tr', null, h('td', null, 'w'))), null),
            h('tr', null, h('td', null, () => boom())),
          ),
        ),
      ),
  },
  {
    // Two levels down: the parser inserts a `<tbody>` and a `<tr>`.
    name: 'cells straight in a <table> (the parser inserts the <tbody> and the <tr>)',
    // Hydrating rows straight in a `<table>` mismatches in string mode too.
    hydrationGap: 5284,
    page: () =>
      page(
        h(
          'table',
          null,
          boundary(
            (err) => h('td', null, `fallback: ${(err as Error).message}`),
            h(waits(() => h('td', null, 'w')), null),
            h('td', null, () => boom()),
          ),
        ),
      ),
  },
  {
    name: 'rows in a <table> and a fallback with its own <tbody>',
    // Hydrating rows straight in a `<table>` mismatches in string mode too.
    hydrationGap: 5284,
    page: () =>
      page(
        h(
          'table',
          null,
          boundary(
            (err) => h('tbody', null, h('tr', null, h('td', null, `fallback: ${(err as Error).message}`))),
            h(waits(() => h('tr', null, h('td', null, 'w'))), null),
            h('tr', null, h('td', null, () => boom())),
          ),
          h('tr', null, h('td', null, 'behind')),
        ),
      ),
  },
  {
    name: 'rows in a <table> and a fallback with its own <tbody>, nothing behind',
    page: () =>
      page(
        h(
          'table',
          null,
          boundary(
            (err) => h('tbody', null, h('tr', null, h('td', null, `fallback: ${(err as Error).message}`))),
            h(waits(() => h('tr', null, h('td', null, 'w'))), null),
            h('tr', null, h('td', null, () => boom())),
          ),
        ),
      ),
  },
  {
    name: 'inside a <select>',
    page: () =>
      page(
        h(
          'select',
          null,
          boundary(
            (err) => h('option', null, `fallback: ${(err as Error).message}`),
            h(waits(() => h('option', null, 'w')), null),
            h('option', null, () => boom()),
          ),
        ),
      ),
  },
  {
    name: 'inside an <svg>',
    page: () =>
      page(
        h(
          'svg',
          { width: '10', height: '10' },
          boundary(
            (err) => h('text', null, `fallback: ${(err as Error).message}`),
            h(waits(() => h('g', null)), null),
            h('g', null, h('rect', { width: '1', height: '1' }), h('text', null, () => boom())),
          ),
        ),
        h('p', null, 'after the svg'),
      ),
  },
  {
    name: 'inside a <math>',
    page: () =>
      page(
        h(
          'math',
          null,
          boundary(
            (err) => h('mi', null, `fallback: ${(err as Error).message}`),
            h(waits(() => h('mi', null, 'w')), null),
            h('mrow', null, h('mi', null, 'x'), h('mn', null, () => boom())),
          ),
        ),
      ),
  },
  {
    name: 'a <For> row',
    page: () =>
      page(
        boundary(
          fallback,
          h(Wait, null),
          h(
            'ul',
            null,
            h(For, {
              each: () => [1, 2, 3],
              by: (n: number) => n,
              children: (n: number) => h('li', null, () => (n === 2 ? boom() : String(n))),
            }),
          ),
        ),
      ),
  },
  {
    name: 'a fallback holding </script>, </template> and a comment (the swap script stays one script)',
    page: () =>
      page(
        boundary(
          () => h('div', { class: 'fb', dangerouslySetInnerHTML: { __html: '<b>a</b></template></script><!--c--><i>x</i>' } }),
          h(Wait, null),
          h('section', null, () => boom()),
        ),
      ),
  },
  {
    name: 'nested: the inner boundary fails late, the outer range stays',
    page: () =>
      page(
        boundary(
          fallback,
          h(Wait, null),
          h('div', null, h('b', null, 'outer'), boundary(fallback, h(Wait, null), h('p', null, () => boom()))),
        ),
      ),
  },
  {
    name: 'nested: both fail late, the outer fallback replaces everything',
    page: () =>
      page(
        boundary(
          fallback,
          h(Wait, null),
          h('div', null, boundary(fallback, h(Wait, null), h('p', null, () => boom()))),
          h('section', null, () => boom()),
        ),
      ),
  },
  {
    name: 'nested inside an <svg>: both deferred, inner first',
    page: () =>
      page(
        h(
          'svg',
          null,
          boundary(
            (err) => h('text', null, `outer: ${(err as Error).message}`),
            h(waits(() => h('g', null)), null),
            h(
              'g',
              null,
              boundary(
                (err) => h('text', null, `inner: ${(err as Error).message}`),
                h(waits(() => h('g', null)), null),
                h('text', null, () => boom()),
              ),
            ),
            h('g', null, () => boom()),
          ),
        ),
      ),
  },
]
