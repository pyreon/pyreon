/**
 * The number in the start marker of an async range (#5483): how many
 * components were entered at that place before the async one, since the last
 * node the browser cannot skip. None writes the plain marker.
 */
import {
  type ComponentFn,
  ErrorBoundary,
  For,
  Fragment,
  h,
  lazy,
  Suspense,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _esc, _ssr, _ssrDeferred, _ssrNode, renderToStream, renderToString } from '../index'
import { asyncStart, behind, LOST } from '../place'

const Async = (async () => h('b', null, 'x')) as unknown as ComponentFn
const Nothing: ComponentFn = () => null
const Kids: ComponentFn = (props) => props.children as VNodeChild
const async = h(Async, null)
const nothing = h(Nothing, null)

/** Comes later, and renders nothing then. */
const later = () => Promise.resolve(nothing) as never

/** One that renders something of its own meanwhile. */
const Mailer: ComponentFn = () => {
  void renderToString(h('i', null, nothing))

  return async
}

const RANGE = '<b>x</b><!--$pae-->'

async function streamed(page: VNode): Promise<string> {
  let html = ''
  const reader = renderToStream(page).pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) html += part.value

  return html
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('the number of an async component', () => {
  it.each<[string, VNode, string]>([
    ['first in an element', h('p', null, async), `<p><!--$pas-->${RANGE}</p>`],
    ['the root of a component', h(() => async, null), `<!--$pas1-->${RANGE}`],
    [
      'the root of two',
      h('p', null, h(Kids, null, h(Kids, null, async))),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    [
      'behind components that rendered nothing',
      h('p', null, nothing, nothing, async),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    [
      'behind one in a fragment',
      h('p', null, h(Fragment, null, nothing), async),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind one in a list',
      h('p', null, [nothing] as never, async),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind whitespace, which hydration skips',
      h('p', null, nothing, ' ', async),
      `<p> <!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind a node',
      h('p', null, nothing, h('i', null), async),
      `<p><i></i><!--$pas-->${RANGE}</p>`,
    ],
    ['behind text', h('p', null, nothing, 'a', async), `<p>a<!--$pas-->${RANGE}</p>`],
    [
      'behind another one',
      h('p', null, nothing, async, async),
      `<p><!--$pas1-->${RANGE}<!--$pas-->${RANGE}</p>`,
    ],
    [
      'in a function',
      h('p', null, nothing, () => async),
      `<p><!--$--><!--$pas-->${RANGE}<!--/$--></p>`,
    ],
    [
      'behind an empty function',
      h('p', null, nothing, () => null, async),
      `<p><!--$--><!--/$--><!--$pas-->${RANGE}</p>`,
    ],
    [
      'behind a promise of a node',
      h('p', null, nothing, Promise.resolve(h('i', null)) as never, async),
      `<p><i></i><!--$pas-->${RANGE}</p>`,
    ],
    [
      'behind one that comes later and renders nothing',
      h('p', null, nothing, later(), async),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    ['behind one that comes later, first', h('p', null, later(), async), `<p><!--$pas1-->${RANGE}</p>`],
    [
      'behind one that comes later, first in a component',
      h('p', null, h(Kids, null, later(), async)),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    [
      'behind one that loads first, which has a range',
      h('p', null, nothing, h(lazy(async () => ({ default: Nothing })), null), nothing, async),
      `<p><!--$--><!--/$--><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'in a component that renders something of its own',
      h('p', null, nothing, h(Mailer, null)),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    [
      'in another one',
      h('p', null, h((async () => h(Kids, null, async)) as unknown as ComponentFn, null)),
      `<p><!--$pas--><!--$pas1-->${RANGE}<!--$pae--></p>`,
    ],
    [
      'in a row of a list',
      h(
        'p',
        null,
        h(For, { each: [1], by: (n: number) => n, children: () => h(Kids, null, async) }),
      ),
      `<p><!--pyreon-for--><!--k:1--><!--$pas1-->${RANGE}<!--/pyreon-for--></p>`,
    ],
  ])('%s', async (_name, page, html) => {
    expect(await renderToString(page)).toBe(html)
    expect(await streamed(page)).toBe(html)
  })

  it('counts for each page that is rendered at the same time', async () => {
    const pages = [1, 2, 3].map((n) =>
      h('p', null, ...Array.from({ length: n }, () => [later(), nothing] as never), async),
    )
    const html = [1, 2, 3].map((n) => `<p><!--$pas${n * 2}-->${RANGE}</p>`)
    expect(await Promise.all(pages.map((page) => renderToString(page)))).toEqual(html)
  })

  it('counts in and behind the fallback of a part that failed while other pages are rendered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Fails = (async () => {
      throw new Error('no data')
    }) as unknown as ComponentFn
    const fallback = () => h(Fragment, null, nothing, later(), async)
    const fails = () =>
      h('p', null, nothing, h(ErrorBoundary, { fallback }, h(Fails, null)), nothing, async)
    const waits = () => h('p', null, nothing, later(), nothing, async)

    const alone = await renderToString(fails())
    expect(alone).toContain(`<!--$pas2-->${RANGE}<!--/$--><!--$pas1-->${RANGE}</p>`)
    const other = `<p><!--$pas3-->${RANGE}</p>`
    const pages = [waits(), fails(), waits(), fails(), waits()]
    expect(await Promise.all(pages.map((page) => renderToString(page)))).toEqual([
      other,
      alone,
      other,
      alone,
      other,
    ])
  })

  it('starts again behind a fallback that ends with a component without a node', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Fails = (async () => {
      throw new Error('no data')
    }) as unknown as ComponentFn
    const FailsAtOnce: ComponentFn = () => {
      throw new Error('no data')
    }
    for (const Part of [Fails, FailsAtOnce]) {
      for (const fallback of [() => nothing, () => h(Fragment, null, 'sorry', nothing, nothing)]) {
        const page = h('p', null, h(ErrorBoundary, { fallback }, h(Part, null)), async)
        for (const html of [await renderToString(page), await streamed(page)]) {
          expect(html.slice(html.lastIndexOf('<!--$pas'))).toBe(`<!--$pas-->${RANGE}</p>`)
        }
      }
    }
  })

  it('counts behind anything with a then, not only a Promise', async () => {
    // oxlint-disable-next-line unicorn/no-thenable -- a hand-made thenable is the case under test
    const thenable = { then: (done: (node: unknown) => void) => done(nothing) } as never
    for (const page of [h('p', null, thenable, async), h('p', null, [thenable, async])]) {
      expect(await renderToString(page)).toBe(`<p><!--$pas1-->${RANGE}</p>`)
      expect(await streamed(page)).toBe(`<p><!--$pas1-->${RANGE}</p>`)
    }
  })

  it('starts again behind <Suspense>', async () => {
    const page = h('p', null, nothing, h(Suspense, { fallback: 'wait' }, 'a'), async)
    expect(await renderToString(page)).toBe(`<p><!--$-->a<!--/$--><!--$pas-->${RANGE}</p>`)
    expect(await streamed(page)).toContain('wait<!--/$--><!--$pas-->')
  })

  it('starts again in the content of <Suspense>', async () => {
    const page = h('p', null, nothing, h(Suspense, { fallback: 'wait' }, h(Kids, null, async)))
    expect(await renderToString(page)).toBe(`<p><!--$--><!--$pas1-->${RANGE}<!--/$--></p>`)
    expect(await streamed(page)).toContain(`<template id="pyreon-t-0"><!--$pas1-->${RANGE}</template>`)
  })

  // What the compiler writes for the server: the holes of a template are rendered
  // on their own and joined afterwards.
  it.each<[string, () => unknown, string]>([
    [
      'next to each other',
      () => _ssrDeferred(() => _ssr(['<p>', '', '</p>'], _ssrNode(nothing), _ssrNode(async))),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'with whitespace between',
      () => _ssrDeferred(() => _ssr(['<p>', ' ', '</p>'], _ssrNode(nothing), _ssrNode(async))),
      `<p> <!--$pas1-->${RANGE}</p>`,
    ],
    [
      'with a node between',
      () =>
        _ssrDeferred(() => _ssr(['<p>', '<i></i>', '</p>'], _ssrNode(nothing), _ssrNode(async))),
      `<p><i></i><!--$pas-->${RANGE}</p>`,
    ],
    [
      'with an element between that goes out as one string',
      () =>
        _ssrDeferred(() =>
          _ssr(
            ['<p>', '<svg>', '</svg>', '</p>'],
            _ssrNode(nothing),
            _ssrNode(nothing, 's'),
            _ssrNode(async),
          ),
        ),
      `<p><svg></svg><!--$pas-->${RANGE}</p>`,
    ],
    [
      'with an empty text between',
      () =>
        _ssrDeferred(() =>
          _ssr(['<p>', '', '', '</p>'], _ssrNode(nothing), _esc(''), _ssrNode(async)),
        ),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'with a text between',
      () =>
        _ssrDeferred(() =>
          _ssr(['<p>', '', '', '</p>'], _ssrNode(nothing), _esc('a'), _ssrNode(async)),
        ),
      `<p>a<!--$pas-->${RANGE}</p>`,
    ],
    [
      'with a template in the children of the async one',
      () =>
        _ssrDeferred(() =>
          _ssr(
            ['<p>', '', '</p>'],
            _ssrNode(nothing),
            _ssrNode(h(Async, { children: _ssr(['<i>', '', '</i>'], _esc('a'), _esc(nothing)) } as never)),
          ),
        ),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind one that comes later and renders nothing',
      () =>
        _ssrDeferred(() =>
          _ssr(['<p>', '', '', '</p>'], _ssrNode(nothing), _ssrNode(later()), _ssrNode(async)),
        ),
      `<p><!--$pas2-->${RANGE}</p>`,
    ],
    [
      'behind an async one',
      () =>
        _ssrDeferred(() =>
          _ssr(['<p>', '', '', '</p>'], _ssrNode(async), _ssrNode(nothing), _ssrNode(async)),
        ),
      `<p><!--$pas-->${RANGE}<!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind an async one with a component at its end',
      () =>
        _ssrDeferred(() =>
          _ssr(['<p>', '', '</p>'], _ssrNode(h(Fragment, null, async, nothing)), _ssrNode(async)),
        ),
      `<p><!--$pas-->${RANGE}<!--$pas1-->${RANGE}</p>`,
    ],
    [
      'behind such a one and a node',
      () =>
        _ssrDeferred(() =>
          _ssr(
            ['<p>', '<i></i>', '</p>'],
            _ssrNode(h(Fragment, null, async, nothing)),
            _ssrNode(async),
          ),
        ),
      `<p><!--$pas-->${RANGE}<i></i><!--$pas-->${RANGE}</p>`,
    ],
    [
      'as a value of an expression',
      () => _ssrDeferred(() => _ssr(['<p>', '', '</p>'], _ssrNode(nothing), _esc(async))),
      `<p><!--$pas1-->${RANGE}</p>`,
    ],
    [
      'as a value of an expression, behind whitespace of its own',
      () =>
        _ssrDeferred(() =>
          _ssr(
            ['<p>', '', '</p>'],
            _ssrNode(nothing),
            _esc(h(Fragment, null, ' ', nothing, async)),
          ),
        ),
      `<p> <!--$pas2-->${RANGE}</p>`,
    ],
  ])('in the holes of a template, %s', async (_name, page, html) => {
    expect(await renderToString(h(page as ComponentFn, null))).toBe(html)
    expect(await streamed(h(page as ComponentFn, null))).toBe(html)
  })
})

describe('a place that nobody kept', () => {
  it('is an error in development, also behind other components', () => {
    expect(() => asyncStart(LOST)).toThrow('[Pyreon] The server render went on after a wait')
    expect(() => behind('<!--$pas2-->', LOST)).toThrow('[Pyreon]')
  })

  it('is a range of nobody in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(asyncStart(LOST)).toBe('<!--$pasNaN-->')
    expect(behind(asyncStart(LOST), 2)).toBe('<!--$pasNaN-->')
  })
})
