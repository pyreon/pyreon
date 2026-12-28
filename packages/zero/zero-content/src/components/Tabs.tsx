import { computed, signal } from '@pyreon/reactivity'
import { cx, Fragment } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'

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

export function Tabs(props: TabsProps): VNodeChild {
  const items = computed(() => {
    if (props.items) return props.items
    const childs = panels(props.children)

    return (props.labels ?? []).map((label, i) => ({ label, content: childs[i] ?? null }))
  })

  const chosen = signal(Math.max(props.initial ?? 0, 0))

  /** The last tab when the list got shorter than the choice. */
  const active = (): number => Math.min(chosen(), items().length - 1)

  return (
    <div class={cx(['pyreon-tabs', props.class])}>
      <div role="tablist" class="pyreon-tabs__list">
        {() => items().map((item, i) => (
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
            {item.label}
          </button>
        ))}
      </div>
      {() => items().map((item, i) => (
        <div
          role="tabpanel"
          class={() =>
            active() === i
              ? 'pyreon-tabs__panel pyreon-tabs__panel--active'
              : 'pyreon-tabs__panel'
          }
          hidden={() => active() !== i}
        >
          {item.content}
        </div>
      ))}
    </div>
  )
}
