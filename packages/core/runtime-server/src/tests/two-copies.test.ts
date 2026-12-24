/**
 * A server can hold this package twice: `./internal` from one copy, the renderer
 * from another. What the renderer hands to `./internal`, and what `./internal`
 * asks of the renderer, works between the two.
 */
import { h } from '@pyreon/core'
import { renderToStream } from '../index'
import type * as Internal from '../internal'

let own: typeof Internal
let other: typeof Internal

beforeAll(async () => {
  own = await import('../internal')
  vi.resetModules()
  other = await import('../internal')
})

it('the two are copies', () => {
  expect(other._renderToTextStream).not.toBe(own._renderToTextStream)
})

it('the text stream of the other copy gives strings', async () => {
  const chunks: unknown[] = []
  for await (const chunk of other._renderToTextStream(renderToStream, h('p', null, 'one'), {})) chunks.push(chunk)
  expect(chunks).toEqual(['<p>one</p>'])
})

it('the other copy knows where the render is', async () => {
  const seen: unknown[] = []
  const Part = () => (seen.push(other._renderPosition()?.path), null)
  await new Response(renderToStream(h('div', null, h(Part, null), h(Part, null)))).text()
  expect(seen).toEqual([[0], [1]])
})
