import { signal } from '@pyreon/reactivity'
import { cx, For, Fragment, nativeCompat } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { _childInLayer, _isVNode } from '@pyreon/core/internal'

// ─── <Tabs> — generic tab strip (PR-K audit H2) ───────────────────────────
//
// Renders labeled panels with one active at a time. Distinct from
// <CodeGroup> in that the labels can be any string + the panel
// content is arbitrary children (not just code). Used in docs for
// "Install" / "Use" / "Configure" style flows.
//
// Two render shapes:
//
//   1. Children API — pass labels + children as parallel arrays. Simple
//      to author from MDX.
//
//   2. Props API — pass `items: Array<{ label, content }>`. Used for
//      programmatic tabs derived from a config / data source.

export interface TabsProps {
  /** Tab labels in display order. */
  labels?: string[]
  /** Child panels — one per label, in source order. Used with `labels`. */
  children?: VNodeChild[] | VNodeChild
  /** Programmatic items API; mutually exclusive with `labels`+`children`. */
  items?: Array<{ label: string; content: VNodeChild }>
  /** Index of the initially-active tab. Default `0`. */
  initial?: number
  /** Optional class name applied to the outer wrapper. */
  class?: string
}

/** The panels, one per label. In a fragment, or in an app of a compat layer, they are the children of one VNode. */
function panels(children: VNodeChild): VNodeChild[] {
  if (_isVNode(children) && children.type === Fragment) return children.children

  return Array.isArray(children) ? children : [children]
}

export const Tabs = /* @__PURE__ */ nativeCompat(function Tabs(props: TabsProps): VNodeChild {
  const chosen = signal(Math.max(props.initial ?? 0, 0))

  const count = (): number => (props.items ?? props.labels ?? []).length

  const labelOf = (i: number): VNodeChild => (props.items ? props.items[i]?.label : props.labels?.[i])

  const contentOf = (i: number): VNodeChild => (props.items ? props.items[i]?.content : panels(props.children)[i]) ?? null

  /** The last tab when the list got shorter than the choice. */
  const active = (): number => Math.min(chosen(), count() - 1)

  /** A tab keeps its button and its panel, and each follows what is its own. Only another number of tabs makes or takes one. */
  const tabs = (): number[] => Array.from({ length: count() }, (_, i) => i)

  /** In an app of a compat layer the layer shows the content, so a new render of the app changes it and does not make it anew. */
  const shown = (i: number): VNodeChild => _childInLayer(() => contentOf(i), (value) => value as VNodeChild) ?? (() => contentOf(i))

  return (
    <div class={cx(['pyreon-tabs', props.class])}>
      <div role="tablist" class="pyreon-tabs__list">
        <For each={tabs} by={(i) => i}>
          {(i) => (
            <button
              type="button"
              role="tab"
              class={() =>
                active() === i
                  ? 'pyreon-tabs__tab pyreon-tabs__tab--active'
                  : 'pyreon-tabs__tab'
              }
              aria-selected={() => active() === i ? 'true' : 'false'}
              tabIndex={() => active() === i ? 0 : -1}
              onClick={() => chosen.set(i)}
            >
              {() => labelOf(i)}
            </button>
          )}
        </For>
      </div>
      <For each={tabs} by={(i) => i}>
        {(i) => {
          const content = shown(i)

          return (
            <div
              role="tabpanel"
              class={() =>
                active() === i
                  ? 'pyreon-tabs__panel pyreon-tabs__panel--active'
                  : 'pyreon-tabs__panel'
              }
              hidden={() => active() !== i}
            >
              {content}
            </div>
          )
        }}
      </For>
    </div>
  )
})
