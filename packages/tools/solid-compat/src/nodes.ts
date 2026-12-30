/**
 * JSX in Solid is a node, so an expression that gives a list with the same JSX in it again leaves its nodes on the page:
 * `{mapped()}` of `mapArray`, `{shown()}` of `children`, a list in another order. Here JSX is only a description of nodes, so the
 * list is shown through `<For>`, with the description itself as the key.
 */
import { For, Fragment, h, type VNode, type VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { _frameReads, _replayReads, _requestOwner } from '@pyreon/reactivity/internal'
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

/** Makes the list for one place: its rows, with what `next` gives when something changes that it reads. `first` is there already. */
type ShowList = (first: VNodeChild, next: () => VNodeChild) => VNodeChild

/**
 * An expression that gives a list. `place` is called for each place that shows it: the same JSX may stand in every row. The first
 * one also follows what the running expression has read. That has to return this same content from now on, and no more than that.
 */
export function nodeList(place: (show: ShowList) => VNodeChild): VNodeChild {
  let reads = _frameReads()
  const make = (): VNodeChild =>
    place((first, next) => {
      let given = first
      let known = reads
      reads = null
      let rows: NodeRow[] = []
      let made = 0

      return For<NodeRow>({
        each: () => {
          const now = given ?? next()
          if (known) _replayReads(known)
          given = known = null
          rows = matchRows(rows, listIn(now), (row, key) => row ?? { key, id: made++ })

          return rows
        },
        by: ({ id }) => id,
        // The renderer takes any child for a row, the type of `<For>` only an element.
        children: ({ key }) => key as VNode,
      })
    })
  if (_requestOwner()) return make()
  const live: Required<LiveFragment> = {
    _mount: (parent, anchor) => mountChild(make(), parent, anchor),
    _hydrate: (node, parent, anchor, hydrate) => hydrate(make(), node, parent, anchor),
  }

  // The renderer leaves such a fragment in place when it gets the same one again.
  return Object.assign(h(Fragment, null), live)
}
