/** Children as a list of what is shown: for a component that looks at them. */
import { Fragment, type VNode, type VNodeChild, type VNodeChildAtom } from '@pyreon/core'
import { type Accessor, createMemo } from './primitives'

export type ResolvedChildren = VNodeChildAtom | VNodeChildAtom[]
export type ChildrenReturn = Accessor<ResolvedChildren> & { toArray: () => VNodeChildAtom[] }

const isCall = (content: VNodeChild): content is () => VNodeChild => typeof content === 'function' && content.length === 0

const inFragment = (content: VNodeChild): VNodeChild =>
  (content as VNode | null)?.type === Fragment ? (content as VNode).children : content

/** Calls every function without arguments and puts all lists into one, also that of a fragment. */
function resolve(content: VNodeChild): ResolvedChildren {
  if (isCall(content)) return resolve(content())
  const list = inFragment(content)
  if (!Array.isArray(list)) return content as VNodeChildAtom

  return list.flatMap((child) => resolve(child))
}

/** Each expression keeps what it gave until something changes that it reads itself. */
function remembered(content: VNodeChild): VNodeChild {
  if (isCall(content)) return createMemo(content) as VNodeChild
  const list = inFragment(content)

  return Array.isArray(list) ? list.map(remembered) : content
}

function listOf(content: ResolvedChildren): VNodeChildAtom[] {
  if (Array.isArray(content)) return content

  return content === null || content === undefined ? [] : [content]
}

/** Solid's `children`: the children as they are shown. */
export function children(fn: () => VNodeChild): ChildrenReturn {
  const given = createMemo(() => remembered(fn()))
  const resolved = createMemo(() => resolve(given()))

  return Object.assign(() => resolved(), { toArray: () => listOf(resolved()) })
}
