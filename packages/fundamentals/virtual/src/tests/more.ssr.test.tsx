// @vitest-environment node
//
// `more` is client-only: a server render builds the virtualizer (its options run, so the first page's count is
// known) but never mounts it, so nothing fetches — not even for an empty list whose end is trivially in view.
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { loadMore, useVirtualizer, useWindowVirtualizer } from '../index'

describe('more on the server', () => {
  it('renders without calling fetchNextPage', async () => {
    const fetchNextPage = vi.fn(() => {})
    const more = loadMore({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage })
    const List = () => {
      const v = useVirtualizer(() => ({ count: 0, getScrollElement: () => null, estimateSize: () => 20, more }))
      const w = useWindowVirtualizer(() => ({ count: 0, estimateSize: () => 20, more }))
      return h('ul', null, () => String(v.virtualItems().length + w.virtualItems().length))
    }
    const html = await renderToString(h(List, null))
    expect(html).toContain('<ul')
    expect(fetchNextPage).not.toHaveBeenCalled()
  })
})
