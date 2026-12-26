/**
 * `<Portal>` on the server (#5434): it writes nothing, runs nothing and never
 * throws. This suite runs without a DOM, as a server does. Hydration of the same
 * shapes is in runtime-dom's `hydrate-portal.test.tsx`.
 */
import type { VNode, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, For, Fragment, h, Portal, Show, Suspense } from '@pyreon/core'
import { describe, expect, it, vi } from 'vitest'
import { renderToStream, renderToString } from '../index'

async function streamed(node: VNode): Promise<string> {
  let out = ''
  for await (const chunk of renderToStream(node).pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) out += chunk
  return out
}

describe.each([
  ['renderToString', renderToString],
  ['renderToStream', streamed],
] as const)('<Portal> with %s', (_name, render) => {
  const content = vi.fn(() => h('p', null, 'in portal'))
  const inPortal = () => h(Portal, null, h(content, null))
  const main = (...children: VNodeChild[]) => h('main', null, ...children)

  it.each<[string, () => VNode, string]>([
    ['alone', inPortal, ''],
    ['between elements', () => main(h('i', null), inPortal(), h('b', null)), '<main><i></i><b></b></main>'],
    ['in a fragment', () => h(Fragment, null, 'a', inPortal(), 'b'), 'ab'],
    ['in a condition', () => main(() => inPortal(), 'b'), '<main><!--$--><!--/$-->b</main>'],
    ['in <Show>', () => main(h(Show, { when: () => true }, inPortal()), 'b'), '<main><!--$--><!--/$-->b</main>'],
    [
      'in <ErrorBoundary>',
      () => main(h(ErrorBoundary, { fallback: () => 'failed' }, inPortal()), 'b'),
      '<main><!--$--><!--/$-->b</main>',
    ],
    [
      'in <For> rows',
      () => h('ul', null, h(For, { each: () => [1, 2], by: (r: unknown) => r as number, children: (r: unknown) => h('li', null, String(r), inPortal()) })),
      '<ul><!--pyreon-for--><li>1</li><li>2</li><!--/pyreon-for:1 2--></ul>',
    ],
  ])('%s', async (_shape, tree, html) => {
    expect(await render(tree())).toBe(html)
    expect(content).not.toHaveBeenCalled()
  })

  it('in <Suspense>', async () => {
    const html = await render(main(h(Suspense, { fallback: h('u', null) }, h('i', null), inPortal()), 'b'))
    expect(html).toContain('<i></i>')
    expect(html).not.toContain('in portal')
    expect(content).not.toHaveBeenCalled()
  })

  it('does not call a target function, which reads the document', async () => {
    expect(typeof document).toBe('undefined')
    expect(await render(main(h(Portal, { target: () => document.body }, 'x'), 'b'))).toBe('<main>b</main>')
  })
})
