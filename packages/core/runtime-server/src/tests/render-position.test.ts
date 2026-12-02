/**
 * `_renderPosition` (`@pyreon/runtime-server/internal`): the tree-order slot of
 * the current render. `@pyreon/server`'s stream mode ranks `useHead()` entries
 * by it, so a late Suspense boundary's registrations sit where the boundary
 * sits in the tree, not where it resolved in time.
 */
import { type ComponentFn, h, Suspense } from '@pyreon/core'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _renderPosition } from '../internal'

async function drain(s: ReadableStream<string>): Promise<string> {
  const reader = s.getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

describe('_renderPosition', () => {
  it('is undefined outside a render', () => {
    expect(_renderPosition()).toBeUndefined()
  })

  it('counts in render order inside a request', async () => {
    const seen: Array<readonly number[] | undefined> = []
    const Take: ComponentFn = () => {
      seen.push(_renderPosition())
      return null
    }
    await runWithRequestContext(() => renderToString(h('div', null, h(Take, null), h(Take, null))))
    expect(seen).toEqual([[0], [1]])
  })

  it('a late boundary takes its slot where it sits: its children rank under it, later shell content after it', async () => {
    const seen: Record<string, readonly number[] | undefined> = {}
    const take = (name: string): ComponentFn => () => {
      seen[name] = _renderPosition()
      return null
    }
    const Late = (async () => {
      await Promise.resolve()
      return h('div', null, h(take('inner1'), null), h(take('inner2'), null))
    }) as unknown as ComponentFn
    await drain(
      renderToStream(
        h('div', null, h(take('before'), null), h(Suspense, { fallback: null }, h(Late, null)), h(take('after'), null)),
      ),
    )
    expect(seen).toEqual({ before: [0], inner1: [1, 0], inner2: [1, 1], after: [2] })
  })
})
