/**
 * Data-driven list renderer that supports three input modes: children,
 * an array of primitives, or an array of objects.
 * Each item receives positional metadata (first, last, odd, even, position)
 * and optional injected props via `itemProps`. Items can be individually
 * wrapped with `wrapComponent`. Children always take priority over the
 * component+data prop pattern.
 *
 * What a child is, alone or among others, with `itemProps` and `wrapComponent` or without:
 *
 * - A component that is not made yet, `{Row}`: it is made, with `itemProps`.
 * - A function without parameters, `{() => …}`: the compiler makes one of `{open() ? … : …}`. Its value is the child,
 *   and the next value when a signal in it changes. See `isBare` and `follow` in ui-core.
 * - Everything else, an element or text, is on the page as it is.
 */

import type { VNodeChild } from '@pyreon/core'
import { Fragment, h } from '@pyreon/core'
import { _appComponent, _isVNode } from '@pyreon/core/internal'
import { isEmpty, omit } from '@pyreon/ui-core'
import { follow, isBare, renderPlain } from '@pyreon/ui-core/internal'
import { hasGetterProps } from '../../utils'
import type {
  ChildrenProps,
  ElementType,
  ExtendedProps,
  LooseProps,
  ObjectProps,
  ObjectValue,
  SimpleProps,
  SimpleValue,
} from './types'

type ClassifiedData =
  | { type: 'simple'; data: SimpleValue[] }
  | { type: 'complex'; data: ObjectValue[] }
  | null

const classifyData = (data: unknown[]): ClassifiedData => {
  const items = data.filter(
    (item) =>
      item != null && !(typeof item === 'object' && isEmpty(item as Record<string, unknown>)),
  )

  if (items.length === 0) return null

  let isSimple = true
  let isComplex = true

  for (const item of items) {
    if (typeof item === 'string' || typeof item === 'number') {
      isComplex = false
    } else if (typeof item === 'object') {
      isSimple = false
    } else {
      isSimple = false
      isComplex = false
    }
  }

  if (isSimple) return { type: 'simple', data: items as SimpleValue[] }
  if (isComplex) return { type: 'complex', data: items as ObjectValue[] }

  return null
}

const RESERVED_PROPS = [
  'children',
  'component',
  'wrapComponent',
  'data',
  'by',
  'valueName',
  'itemProps',
  'wrapProps',
] as const

type AttachItemProps = ({ i, length }: { i: number; length: number }) => ExtendedProps

const attachItemProps: AttachItemProps = ({ i, length }: { i: number; length: number }) => {
  const position = i + 1

  return {
    index: i,
    first: position === 1,
    last: position === length,
    odd: position % 2 === 1,
    even: position % 2 === 0,
    position,
  }
}

/** One item: `component`, or the element of that name. To `renderPlain` a string is text, as it is among the children. */
const renderItemAs = (component: ElementType | undefined, props: Record<string, unknown>): VNodeChild => {
  if (typeof component !== 'string') return renderPlain(component, props)
  // No `key` on the element, see renderChild.
  const { key: _key, children, ...attributes } = props

  // door: `component` is a tag name
  return children === undefined ? h(component, attributes) : h(component, attributes, children as VNodeChild)
}

/** The fields that an element takes as HTML, in any spelling. */
const HTML_FIELD = /^(?:innerhtml|dangerouslysetinnerhtml|srcdoc)$/i

/** Development only: the warnings already printed, so that a long list prints one. */
let told: Set<string> | undefined

const warnOnce = (message: string) => {
  if (process.env.NODE_ENV !== 'production' && !told?.has(message)) {
    told ??= new Set()
    told.add(message)
    // oxlint-disable-next-line no-console
    console.warn(message)
  }
}

/** What an item gives to `component`: to a component all its fields, to an element only text and attributes. */
const fieldsFor = (component: ElementType | undefined, item: ObjectValue): ObjectValue => {
  const html = typeof component === 'string' ? Object.keys(item).filter((name) => HTML_FIELD.test(name)) : []
  if (html.length === 0) return item
  if (process.env.NODE_ENV !== 'production') {
    warnOnce(
      `[Pyreon] <List component="${component as string}"> left out \`${html.join('`, `')}\` of an item: with a tag name, the ` +
        'fields of an item are text and attributes, not HTML. Pass it in `itemProps`, or use a component.',
    )
  }

  return omit(item, html) as ObjectValue
}

const Component = (props: LooseProps) => {
  // ── Two-path reactive gate ─────────────────────────────────────────────
  // A getter-shaped RESERVED prop (`data={items()}` compiled to `_rp(() =>
  // items())` → getter via `makeReactiveProps`) means the list must RE-RENDER
  // when the underlying signals change. Pre-fix, the full body destructure
  // fired every getter ONCE and `return renderItems()` was a one-shot —
  // `<List data={items()} component={Row}/>` rendered the initial array and
  // never updated.
  //
  // Static case (no getters — the dominant shape): `renderBody()` is invoked
  // once at setup, byte-equivalent to the old body. Reactive case: the body
  // runs inside a `mountReactive` effect via the returned accessor — every
  // prop read (the destructure below runs PER RUN) is tracked, so a signal
  // flip re-renders the list. Children that are a function follow their own
  // signals (`follow`).
  //
  // Re-render semantics are WHOLE-LIST REPLACEMENT (Iterator items carry no
  // vnode keys — see the renderChild note below): correct, never-stale; for
  // large lists with surgical keyed reconciliation use `<For by={...}>`.
  const reactive = hasGetterProps(props, RESERVED_PROPS)

  const renderBody = (): VNodeChild => {
    const {
      by: itemKey,
      valueName,
      children,
      component,
      data,
      wrapComponent,
      wrapProps,
      itemProps,
    } = props
    const Wrapper = _appComponent(wrapComponent)

    const injectItemProps = typeof itemProps === 'function' ? itemProps : () => itemProps

    const injectWrapItemProps = typeof wrapProps === 'function' ? wrapProps : () => wrapProps

    const getKey = (item: string | number, index: number) => {
      if (typeof itemKey === 'function') return itemKey(item, index)
      return index
    }

    /** What stands at one place among the children. */
    const renderContent = (child: unknown, given: Record<string, unknown> | undefined): VNodeChild => {
      if (isBare(child)) return follow(child, (value) => renderContent(value, given))
      if (Array.isArray(child)) return child.map((one) => renderContent(one, given))
      if (_isVNode(child) && child.type === Fragment) return child.children.map((one) => renderContent(one, given))
      if (process.env.NODE_ENV !== 'production' && itemProps && child && child !== true && typeof child !== 'function') {
        warnOnce(
          '[Pyreon] <List itemProps> does not reach a child that is written out, such as <li>…</li>: that one is made ' +
            'before the list sees it. Pass the items as `data` with a `component`, and it gets `itemProps`. ' +
            'Or write the props on the child.',
        )
      }

      return renderPlain(child, given)
    }

    const renderChild = (child: unknown, total = 1, i = 0): VNodeChild => {
      if (!itemProps && !Wrapper) return renderContent(child, undefined)
      const extendedProps = attachItemProps({ i, length: total })
      const content = renderContent(child, itemProps ? injectItemProps({}, extendedProps) : undefined)
      if (!Wrapper) return content

      // NO `key` on the wrapper vnode (removed alongside the reactive-body
      // fix): a fully-keyed array returned from the reactive accessor routes
      // to `mountKeyedList`, which NEVER re-renders an entry whose key
      // survives — with the old index keys a data flip left every row
      // FROZEN. Iterator rows bake plain props (no per-row signals), so
      // whole-list replacement is the only correct reactive semantic. The
      // static path never used the keys (`mountChildren` is positional).
      return <Wrapper {...(wrapProps ? injectWrapItemProps({}, extendedProps) : {})}>{content}</Wrapper>
    }

    const renderChildren = (list: unknown): VNodeChild => {
      if (Array.isArray(list)) return list.map((item, i) => renderChild(item, list.length, i))
      // A fragment stands for what is in it.
      if (_isVNode(list) && list.type === Fragment) return renderChildren(list.children)

      return renderChild(list)
    }

    // --------------------------------------------------------
    // render array of strings or numbers
    // --------------------------------------------------------
    const renderSimpleArray = (simpleData: SimpleValue[]) => {
      const { length } = simpleData

      // Defensive: `renderSimpleArray` is only reached via `renderItems` when
      // `classifyData` returned `{ type: 'simple', data }`, and classifyData
      // returns `null` (never a typed result) for empty input — so `length` is
      // always > 0 here and this guard is unreachable via the public API.
      /* v8 ignore next */
      if (length === 0) return null

      return simpleData.map((item, i) => {
        const key = getKey(item, i)
        const keyName = valueName ?? 'children'
        const extendedProps = attachItemProps({
          i,
          length,
        })

        const finalItemProps = {
          ...(itemProps ? injectItemProps({ [keyName]: item }, extendedProps) : {}),
          [keyName]: item,
        }

        if (Wrapper) {
          const finalWrapProps = wrapProps
            ? injectWrapItemProps({ [keyName]: item }, extendedProps)
            : {}

          // No vnode `key` — see renderChild's note (keyed reuse = frozen rows
          // under the reactive path; whole-list replacement is correct).
          return <Wrapper {...finalWrapProps}>{renderItemAs(component, finalItemProps)}</Wrapper>
        }

        return renderItemAs(component, { key, ...finalItemProps })
      })
    }

    // --------------------------------------------------------
    // render array of objects
    // --------------------------------------------------------
    const getObjectKey = (item: ObjectValue, index: number) => {
      if (!itemKey) return item.key ?? item.id ?? item.itemId ?? index
      if (typeof itemKey === 'function') return itemKey(item, index)
      if (typeof itemKey === 'string') return item[itemKey]

      return index
    }

    const renderComplexArray = (complexData: ObjectValue[]) => {
      const { length } = complexData

      // Defensive: same contract as renderSimpleArray — only reached when
      // classifyData returned `{ type: 'complex', data }`, which is impossible
      // for empty input (classifyData returns null), so `length` is always > 0.
      /* v8 ignore next */
      if (length === 0) return null

      return complexData.map((item, i) => {
        const { component: own, ...rest } = item
        // Only a component. A text there is data, and a field like the others.
        const itemComponent = typeof own === 'function' ? own : undefined
        const renderItem = itemComponent ?? component
        const fields = fieldsFor(renderItem, itemComponent ? rest : item)
        const key = getObjectKey(fields, i)
        const extendedProps = attachItemProps({
          i,
          length,
        })

        const finalItemProps = {
          ...(itemProps ? injectItemProps(item, extendedProps) : {}),
          ...fields,
        }

        if (Wrapper && !itemComponent) {
          const finalWrapProps = wrapProps ? injectWrapItemProps(item, extendedProps) : {}

          // No vnode `key` — see renderChild's note (keyed reuse = frozen rows
          // under the reactive path; whole-list replacement is correct).
          return <Wrapper {...finalWrapProps}>{renderItemAs(renderItem, finalItemProps)}</Wrapper>
        }

        return renderItemAs(renderItem, { key, ...finalItemProps })
      })
    }

    // --------------------------------------------------------
    // render list items
    // --------------------------------------------------------
    const renderItems = (list: unknown): VNodeChild => {
      // `{open() ? … : …}`, or `{props.children}` of a component that hands them on: its value are the children.
      if (isBare(list)) return follow(list, renderItems)
      if (process.env.NODE_ENV !== 'production' && typeof list === 'function' && data && !component) {
        warnOnce(
          '[Pyreon] <List data={…}> does not call a function among its children for each item. Pass it as `component`: it gets the ' +
            'fields of an item as its props, and what `itemProps` gives for its position.',
        )
      }
      // children have priority over props component + data
      if (list || list === 0) return renderChildren(list)

      // render props component + data
      if (component && Array.isArray(data)) {
        const classified = classifyData(data)
        if (!classified) return null
        if (classified.type === 'simple') return renderSimpleArray(classified.data) as VNodeChild

        return renderComplexArray(classified.data) as VNodeChild
      }

      return null
    }

    return renderItems(children)
  }

  return reactive ? () => renderBody() : renderBody()
}

// ---------------------------------------------------------------------------
// Public callable type — overloads expose the generic `<T>` API at the JSX
// boundary while the impl stays loose-typed. TS picks the matching overload
// based on the props object passed:
//
//   <Iterator data={['a','b']} valueName="text" component={Item} />
//   ^ T inferred as string → SimpleProps<string> overload selected
//
//   <Iterator data={users} component={UserCard} />
//   ^ T inferred as User → ObjectProps<User> overload selected
//
//   <Iterator>{...}</Iterator>            → ChildrenProps overload selected
// ---------------------------------------------------------------------------
export interface IteratorComponent {
  // T is inferred from the `data` prop at the JSX site — no explicit
  // generic argument needed. Order matters: SimpleProps first (matches
  // `data: SimpleValue[]`), then ObjectProps (object[]), then ChildrenProps,
  // then a LooseProps fallback.
  //
  // The narrow overloads (Simple / Object / Children) drive per-mode T
  // inference and stricter compile-time errors for direct callers (e.g.
  // `valueName` required for primitive arrays, forbidden for object arrays).
  // The LooseProps fallback exists for forwarding patterns where the props
  // type is a wide union that doesn't bind to any single narrow overload —
  // notably `Partial<(typeof Wrapper)['$$types']>` spread back into the JSX
  // site after `@pyreon/rocketstyle`'s 4-overload-aware `ExtractProps`
  // distributes the union across all of Iterator's call signatures. Without
  // the loose binding home, the wide union has nowhere to land and TS
  // reports "no overload matches this call" at every forwarding site.
  //
  // Direct callers still see the strict per-mode errors — the loose fallback
  // only fires when none of the three narrow overloads match.
  <T extends SimpleValue>(props: SimpleProps<T>): VNodeChild
  <T extends ObjectValue>(props: ObjectProps<T>): VNodeChild
  (props: ChildrenProps): VNodeChild
  (props: LooseProps): VNodeChild
  isIterator: true
  RESERVED_PROPS: typeof RESERVED_PROPS
  displayName?: string
}

// PURE, as in List: without it every import from this package carries the list code.
const Iterator = /* @__PURE__ */ Object.assign(Component, {
  isIterator: true as const,
  RESERVED_PROPS,
}) as unknown as IteratorComponent

export default Iterator
