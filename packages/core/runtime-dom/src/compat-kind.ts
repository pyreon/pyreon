/** What a child of a React or Preact app is, for `compat-instance.ts`: a position shows one kind at a time. */
import type { VNode, VNodeChild } from '@pyreon/core'
import { Fragment, Match } from '@pyreon/core'
import { _isVNode, _isVNodeLike } from '@pyreon/core/internal'
import { keepsItself } from './live-fragment'

export const EMPTY = 0
export const TEXT = 1
export const LIST = 2
export const HOST = 3
export const COMPONENT = 4
export const FOREIGN = 5

export function kindOf(v: VNodeChild): number {
  if (v == null || typeof v === 'boolean' || v === '') return EMPTY
  if (typeof v === 'function') return FOREIGN
  if (typeof v !== 'object') return TEXT
  if (Array.isArray(v)) return LIST
  if (!_isVNodeLike(v)) return TEXT
  const { type } = v as VNode
  if (typeof type === 'string') return HOST
  if ((type as { _compat?: true })?._compat) return COMPONENT

  return type === Fragment && !('_mount' in v) ? LIST : FOREIGN
}

/**
 * What a component returned, or an element's children, as a list. A fragment
 * without a key is only its children here, as in React.
 */
export function rootKids(out: VNodeChild): VNodeChild[] {
  return kindOf(out) === LIST && ((out as VNode).key ?? null) === null ? listOf(out) : [out]
}

export function listOf(v: VNodeChild): VNodeChild[] {
  return Array.isArray(v) ? v : (v as VNode).children
}

/** Whether `<Switch>` finds a `<Match>` in it, also in a list or a fragment. Each of them has its own live position. */
export function holdsMatch(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(holdsMatch)
  if (!_isVNode(v) || keepsItself(v)) return false

  return v.type === Match || (v.type === Fragment && (holdsMatch(v.children) || holdsMatch(v.props.children)))
}
