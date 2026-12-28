/**
 * JSX in Solid is a node, so an expression that gives a list with the same JSX in it again leaves its nodes on the page:
 * `{mapped()}` of `mapArray`, `{shown()}` of `children`, a list in another order. Here JSX is only a description of nodes, so the
 * list is shown through `<For>`, with the description itself as the key.
 */
import { For, Fragment, h, type VNode, type VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { _frameReads, _replayReads } from '@pyreon/reactivity/internal'
import { mountChild } from '@pyreon/runtime-dom'
import type { LiveFragment } from '@pyreon/runtime-dom/compat'
import { matchRows } from './rows'

const listIn = (content: VNodeChild): unknown[] => (Array.isArray(content) ? (content as unknown[]).flat(Infinity) : [content])

/** Text has nothing to keep, and a list of it is one node. */
export const hasNodes = (content: VNodeChild): boolean =>
  Array.isArray(content) && listIn(content).some((item) => typeof item === 'function' || _isVNode(item))

interface NodeRow {
  key: unknown
  id: number
}

/**
 * Shows `first`, and then what `next` gives when something changes that it reads, or that the running expression has read for
 * `first`. The expression has to return this same content from now on, and no more than that.
 */
export function nodeList(first: VNodeChild, next: () => VNodeChild, around: (list: VNode) => VNodeChild): VNodeChild {
  let start: { content: VNodeChild; reads: ReturnType<typeof _frameReads> } | undefined = { content: first, reads: _frameReads() }
  let rows: NodeRow[] = []
  let made = 0
  const content = around(
    For<NodeRow>({
      each: () => {
        const given = start ? start.content : next()
        if (start?.reads) _replayReads(start.reads)
        start = undefined
        rows = matchRows(rows, listIn(given), (row, key) => row ?? { key, id: made++ })

        return rows
      },
      by: ({ id }) => id,
      // The renderer takes any child for a row, the type of `<For>` only an element.
      children: ({ key }) => key as VNode,
    }),
  )
  const live: Required<LiveFragment> = {
    _mount: (parent, anchor) => mountChild(content, parent, anchor),
    _hydrate: (node, parent, anchor, hydrate) => hydrate(content, node, parent, anchor),
  }

  // The renderer leaves such a fragment in place when it gets the same one again.
  return Object.assign(h(Fragment, null, content), live)
}
