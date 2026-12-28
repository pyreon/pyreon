// Web implementation of `<Tabs>` / `<Tab>` — top-level tab navigation.

import { createUniqueId, For, Fragment, h } from '@pyreon/core'
import type { VNode, VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { computed } from '@pyreon/reactivity'
import type { TabProps, TabsProps } from '../types/navigation'
import { Icon } from './Icon'
import { classAfter, contentOf, draw, isLive, valueOf } from './passthrough'

/**
 * `<Tab>` — one entry of a `<Tabs>`. `<Tabs>` reads its props and children
 * directly and never mounts the `<Tab>` element itself; rendered anywhere else
 * it is a transparent wrapper around its children.
 */
export const Tab = (props: TabProps): VNode => h(Fragment, null, contentOf(props, 'children'))

/**
 * The breakpoint is `useSizeClass()`'s (600px), the same one the native
 * targets switch on, so a window that is "regular" to the hook is the one that
 * gets a rail. One static stylesheet rather than inline styles because the
 * layout change is a media query — which an inline style cannot express, and
 * which keeps the SSR markup identical to the client's.
 */
const TABS_CSS =
  '.pyreon-tabs{display:flex;flex-direction:column-reverse;min-height:0;min-width:0}' +
  '.pyreon-tabs__list{display:flex;flex-direction:row;border-top:1px solid rgba(127,127,127,.3)}' +
  '.pyreon-tabs__tab{flex:1 1 0;display:flex;flex-direction:column;align-items:center;gap:2px;' +
  'padding:8px 4px;border:0;background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer;opacity:.7}' +
  '.pyreon-tabs__tab[aria-selected="true"]{opacity:1;font-weight:600}' +
  '.pyreon-tabs__panels{flex:1 1 auto;min-height:0;min-width:0;overflow:auto}' +
  '@media (min-width:600px){.pyreon-tabs{flex-direction:row}' +
  '.pyreon-tabs__list{flex-direction:column;border-top:0;border-right:1px solid rgba(127,127,127,.3);min-width:80px}' +
  '.pyreon-tabs__tab{flex:0 0 auto;padding:12px 8px}}'

interface TabEntry {
  value: string
  /** The `<Tab>`'s own props. A label or an icon can change while the tab stays, so they are read where they are shown. */
  props: Readonly<Record<string, unknown>>
  /** It comes out of an accessor, so another `<Tab>` with other props can take its place. */
  live: boolean
  /** Normalized to an array, which a reactive accessor may return as-is. */
  content: VNodeChild[]
}

/**
 * The `<Tab>` children, flattened through arrays, fragments and the
 * compiler's accessor-wrapped children. Anything that is not a `<Tab>` is
 * dropped with a dev warning — a stray node in a tab bar has nowhere to go.
 */
function collectTabs(children: unknown, out: TabEntry[], live: boolean): TabEntry[] {
  if (children === null || children === undefined || typeof children === 'boolean') return out
  if (typeof children === 'function') return collectTabs((children as () => unknown)(), out, true)
  if (Array.isArray(children)) {
    for (const c of children) collectTabs(c, out, live)
    return out
  }
  if (_isVNode(children)) {
    if (children.type === Fragment) {
      return collectTabs(
        children.children.length > 0 ? children.children : children.props.children,
        out,
        live,
      )
    }
    if ((children.type as unknown) === Tab) {
      const p = children.props as Record<string, unknown>
      const content = children.children.length > 0 ? children.children : contentOf(p, 'children')
      out.push({
        value: String(valueOf(p.value)),
        props: p,
        live,
        content: Array.isArray(content) ? (content as VNodeChild[]) : [content as VNodeChild],
      })

      return out
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    console.warn('[Pyreon] <Tabs> children must be <Tab> elements; a non-<Tab> child was ignored.')
  }

  return out
}

/**
 * `<Tabs>` — top-level tab navigation.
 *
 * Compiles to:
 * - Web (this impl): the WAI-ARIA tabs pattern — `role="tablist"` of
 *   `role="tab"` buttons (`aria-selected`, roving `tabindex`, arrow keys /
 *   Home / End with automatic activation) over `role="tabpanel"` regions. A
 *   bottom bar below 600px of viewport width, a side rail at 600px and wider.
 * - iOS (via PMTC): `PyreonTabs` → SwiftUI `TabView(selection:)`
 * - Android (via PMTC): `PyreonTabs` → Material `BottomNavigation` /
 *   `NavigationRail` by window width
 *
 * A panel mounts the first time its tab is selected and then STAYS mounted —
 * hidden, not destroyed — so switching tabs keeps each tab's state. That is
 * what SwiftUI's `TabView` and the Android runtime do, and the reason this is
 * a primitive rather than a conditional render.
 *
 * A tab can come and go (`{admin() ? <Tab … /> : null}`). It is known by its
 * `value`: the others keep their button, their focus and their panel.
 */
export const Tabs = (props: TabsProps): VNode => {
  const tabs = computed(() => collectTabs(props.children, [], isLive(props, 'children')))
  const uid = createUniqueId()
  // By value, not by position: a tab in front of it may come or go. A value
  // itself cannot be part of an id, because a space ends it in `aria-controls`.
  const numbers = new Map<string, number>()
  const idOf = (part: 'tab' | 'panel', value: string): string => {
    const n = numbers.get(value) ?? numbers.size
    numbers.set(value, n)

    return `${uid}-${part}-${n}`
  }

  // Router-bound tabs (`<Tabs router>`): the selection IS the router's active
  // tab, and selecting goes through the router — including re-selecting the
  // active tab, which pops that tab's stack to its root.
  const router = props.router
  if (process.env.NODE_ENV !== 'production' && router !== undefined && router.activeTab() === undefined) {
    console.warn(
      '[Pyreon] <Tabs router={router}>: this router has no `tabs` — configure them with createRouter({ routes, tabs: routerTabs([{ name, root }]) }).',
    )
  }

  // Deferred read — the compiler emits a signal-valued prop as a getter, and
  // reading it inside each binding is what keeps the selection live.
  const selected = (): string => {
    if (router !== undefined) return String(router.activeTab() ?? '')

    return String(valueOf(props.value))
  }

  const select = (value: string, reselect = false): void => {
    if (router !== undefined) {
      if (value !== selected() || reselect) router.selectTab(value)
      return
    }
    if (value === selected()) return
    props.onChange!(value)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    const now = tabs()
    if (now.length === 0) return
    const current = Math.max(
      0,
      now.findIndex((t) => t.value === selected()),
    )
    let next: number
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (current + 1) % now.length
        break
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (current - 1 + now.length) % now.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = now.length - 1
        break
      default:
        return
    }
    e.preventDefault()
    // In range: a step taken modulo the tab count.
    const { value } = now[next]!
    const root = (e.currentTarget as HTMLElement).ownerDocument
    select(value)
    root.getElementById(idOf('tab', value))?.focus()
  }

  // The roving tabindex needs exactly ONE tabbable tab. When `value` names no
  // tab (an initial `''`, a stale value after the tab set changed) none is
  // selected, and a tabindex keyed only on selection would make every tab
  // `-1` — the whole tab bar unreachable by keyboard. WAI-ARIA's fallback is
  // the first tab.
  const isFallback = (t: TabEntry): boolean =>
    tabs()[0]?.value === t.value && !tabs().some((other) => other.value === selected())

  const button = (t: TabEntry): VNode => {
    const isSelected = (): boolean => selected() === t.value
    // A list keeps the button of a tab that stays, so the entry of today is looked up: its props can be new ones.
    const today = (): TabEntry => (t.live ? (tabs().find((tab) => tab.value === t.value) ?? t) : t)
    const own = (name: string, make: (value: unknown) => VNodeChild): VNodeChild => {
      const read = (): VNodeChild => make(valueOf(today().props[name]))

      return t.live || isLive(t.props, name) || typeof t.props[name] === 'function' ? read : read()
    }

    return h(
      'button',
      {
        type: 'button',
        role: 'tab',
        id: idOf('tab', t.value),
        class: 'pyreon-tabs__tab',
        'aria-controls': idOf('panel', t.value),
        'aria-selected': () => (isSelected() ? 'true' : 'false'),
        tabindex: () => (isSelected() || isFallback(t) ? 0 : -1),
        'data-testid': own('data-testid', (id) => id as string | undefined),
        // A click on the active tab re-selects it (router tabs pop to root);
        // arrow-key activation never does.
        onClick: () => select(t.value, true),
      },
      own('icon', (icon) => (typeof icon === 'string' ? h(Icon, { name: icon }) : null)),
      h('span', null, own('label', String)),
    )
  }

  const panel = (t: TabEntry): VNode => {
    // Lazy, then sticky: the content mounts on the first selection and is
    // never unmounted again. The latch is a computed with `equals`, so the
    // mount accessor below re-runs exactly ONCE (false → true) — a reactive
    // boundary re-run tears down and rebuilds its subtree, which is the state
    // loss this primitive exists to prevent, so it must not re-run per switch.
    let seen = false
    const mounted = computed(
      () => {
        if (selected() === t.value) seen = true
        return seen
      },
      { equals: Object.is },
    )

    return h(
      'div',
      {
        role: 'tabpanel',
        id: idOf('panel', t.value),
        'aria-labelledby': idOf('tab', t.value),
        hidden: () => selected() !== t.value,
      },
      () => {
        if (!mounted()) return null

        return router === undefined ? t.content : [router.withTab(t.value, () => t.content)]
      },
    )
  }
  const each = (render: (t: TabEntry) => VNode): VNode => h(For<TabEntry>, { each: tabs, by: (t) => t.value, children: render })

  return draw(
    'div',
    props,
    { attrs: (bind) => ({ class: bind('class', classAfter('pyreon-tabs')) }) },
    h('style', null, TABS_CSS),
    h('div', { role: 'tablist', class: 'pyreon-tabs__list', onKeyDown }, each(button)),
    h('div', { class: 'pyreon-tabs__panels' }, each(panel)),
  )
}
