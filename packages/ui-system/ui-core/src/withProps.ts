/**
 * Props for content that is there already: the element or the component that a parent gets as a child.
 *
 * One rule: what the content sets itself stays. Beyond that, classes are joined, styles are merged property by
 * property, both refs get the element, and both handlers of an event run, the content's own first.
 *
 * An element has three forms. `h()` makes a VNode. The compiler makes an item that builds its element when it is
 * mounted, and on the server HTML. A VNode gets new props, the element of an item gets them at its mount, and the
 * HTML gets them in its first tag.
 *
 * There are two ways to do it, so that an app pays for what it uses: `withProps` for any props, `withAttributes` for a
 * ref and attributes. They share the rule and `attach`, which knows the three forms.
 */
import type { ClassValue, NativeItem, VNodeChild } from '@pyreon/core'
import { _rp, _wrapSpread, cx, h, makeReactiveProps, mergeProps, normalizeStyleValue, onMount, toKebabCase } from '@pyreon/core'
import { _createVNode, _hostVNode, _isNativeItem, _isVNode } from '@pyreon/core/internal'
import { renderEffect } from '@pyreon/reactivity'
import { _applyProps, _setStyle, delegatedPropName } from '@pyreon/runtime-dom'
import { _declareRootDecoration, _isHydrationActive } from '@pyreon/runtime-dom/internal'

type Props = Record<string, unknown>
/** The HTML of one element on the server (`_ssr` of `@pyreon/runtime-server`), known by its method. */
type ServerElement = { withRootAttrs?: (added: Props, ownStay: true) => VNodeChild }

/** How props get to a VNode, and to the element of an item: `bind` runs at the setup and returns what to do at the mount. */
interface Way {
  merge: (own: Props, added: Props) => Props
  bind: (item: NativeItem, added: Props, served: boolean) => () => () => void
}

const HANDLER = /^on[A-Z]/
const CLASS = /^class(Name)?$/

/** A class or a style of now: it may be a function that returns it, also the one that the compiler writes. */
const now = (value: unknown): unknown => (typeof value === 'function' ? now(value()) : value)

/** One ref or one handler for two. Each is read when it is called, so it may change. */
const both =
  (key: string, own: Props, added: Props) =>
  (...args: unknown[]): unknown => {
    let result: unknown
    for (const one of [own[key], added[key]] as (((...args: unknown[]) => unknown) | { current: unknown } | null | undefined)[]) {
      if (typeof one === 'function') {
        const returned = one(...args)
        result ??= returned
      } else if (one) one.current = args[0]
    }

    return result
  }

const styleText = (style: unknown): string =>
  typeof style === 'string'
    ? style
    : Object.entries((style || {}) as Props)
        .filter(([, value]) => value != null && value !== '' && typeof value !== 'boolean')
        .map(([key, value]) => `${key.startsWith('--') ? key : toKebabCase(key)}: ${normalizeStyleValue(key, value)}`)
        .join('; ')

/** The later declaration of a property wins, so the own ones come last. */
const mergeStyle = (added: unknown, own: unknown): unknown =>
  typeof added === 'string' || typeof own === 'string'
    ? [styleText(added), styleText(own)].filter(Boolean).join('; ')
    : { ...(added as object), ...(own as object) }

const put = (props: Props, key: string, value: unknown): void => {
  // A new property, because the one there may be a getter.
  Object.defineProperty(props, key, { value, writable: true, enumerable: true, configurable: true })
}

/** `own` with what `added` brings. Nothing that can change is read here: a read would subscribe the parent. */
const mergeAttributes = (own: Props, added: Props): Props => {
  const props = mergeProps<Props>(added, own)
  // It belongs to the VNode, and the content has one of its own.
  if (!('key' in own)) delete props.key
  if ('ref' in own && 'ref' in added) put(props, 'ref', both('ref', own, added))

  return props
}

const mergeAll = (own: Props, added: Props): Props => {
  const props = mergeAttributes(own, added)
  for (const key in added) {
    const isClass = CLASS.test(key)
    // A class has two names.
    const ownKey = isClass ? ['class', 'className'].find((name) => name in own) : key
    if (!ownKey || !(ownKey in own)) continue
    if (isClass) {
      delete props[key]
      put(props, ownKey, _rp(() => cx([now(own[ownKey]), now(added[key])] as ClassValue[])))
    } else if (key === 'style') put(props, key, _rp(() => mergeStyle(now(added.style), now(own.style))))
    else if (HANDLER.test(key)) put(props, key, both(key, own, added))
  }

  return props
}

/** Whether the element has set this attribute itself. After hydration ours is there too: the server wrote it. */
const isOwn = (el: Element, name: string, value: unknown, served: boolean): boolean => {
  const present = el.getAttribute(name)
  if (present === null || !served) return present !== null
  // Read only here: the value of a ref or of another function is not for calling.
  const ours = now(value)

  return present !== (ours === true && !name.startsWith('aria-') ? '' : `${ours}`)
}

/**
 * Puts the added class and style on an element that has its own. Ours is what we have put there; the rest is the
 * element's own and stays. `served`: the server has put ours there.
 */
const dress = (el: HTMLElement, added: Props, served: boolean): (() => void) => {
  const { classList, style } = el
  const probe = el.ownerDocument.createElement('i')
  const wanted = probe.style
  let classes: string[] = []
  let styles: [name: string, value: string][] = []
  let ours = served

  return renderEffect(() => {
    classList.remove(...classes)
    classes = cx([now(added.class), now(added.className)] as ClassValue[])
      .split(/\s+/)
      .filter((name) => name && (ours || !classList.contains(name)))
    classList.add(...classes)

    for (const [name, value] of styles) {
      // With another value it is the element's own by now.
      if (style.getPropertyValue(name) === value) style.removeProperty(name)
    }
    styles = []
    _setStyle(probe, now(added.style))
    // A shorthand with a `var()` has no value for its parts, so it goes as a whole.
    const whole = Array.from(wanted.cssText.matchAll(/([\w-]+):[^;]*var\(/g), ([, name]) => name!)
    for (const name of [...Array.from(wanted), ...whole]) {
      const value = wanted.getPropertyValue(name)
      const present = style.getPropertyValue(name)
      if (!value || (present && !(ours && present === value))) continue
      style.setProperty(name, value, wanted.getPropertyPriority(name))
      styles.push([name, value])
    }
    ours = false
  })
}

const bindAll: Way['bind'] = (item, added, served) => {
  const dressed = 'class' in added || 'className' in added || 'style' in added
  // The server put the class and the style into the tag, which the template does not know.
  if (dressed) _declareRootDecoration(item)

  return () => {
    const el = item.el as HTMLElement
    const attributes = { ..._wrapSpread(added) }
    for (const key in attributes) {
      if (CLASS.test(key) || key === 'style') delete attributes[key]
      else if (HANDLER.test(key)) {
        const name = key.slice(2).toLowerCase()
        const own = (el as unknown as Props)[delegatedPropName(name === 'doubleclick' ? 'dblclick' : name)]
        attributes[key] = both(key, { [key]: own }, added)
      } else if (isOwn(el, key, added[key], served)) delete attributes[key]
    }
    const ends = [_applyProps(el, makeReactiveProps(attributes)), dressed && dress(el, added, served)]

    return () => {
      for (const end of ends) if (end) end()
    }
  }
}

/** For a ref and for attributes whose value is a text, an ARIA state or nothing. */
const bindAttributes: Way['bind'] = (item, added, served) => () => {
  const { ref, ...attributes } = added
  const { el } = item
  const setRef = both('ref', {}, { ref })
  setRef(el)
  const ends = Object.entries(attributes)
    .filter(([name, value]) => !isOwn(el, name, value, served))
    .map(([name, value]) =>
      renderEffect(() => {
        const text = now(value)
        if (text == null) el.removeAttribute(name)
        else el.setAttribute(name, `${text}`)
      }),
    )

  return () => {
    setRef(null)
    for (const end of ends) end()
  }
}

/** Shows a compiled item with more props on its element. */
const BoundItem = (props: { item: NativeItem; added: Props; bind: Way['bind'] }): VNodeChild => {
  // An item knows the element that it made last, and it may be shown in two places. A copy knows the one of this place.
  const item = Object.create(props.item) as NativeItem
  onMount(props.bind(item, props.added, _isHydrationActive()))

  return item as unknown as VNodeChild
}

const attach = (content: unknown, added: Props, { merge, bind }: Way): VNodeChild => {
  if (_isNativeItem(content)) return h(BoundItem, { item: content, added, bind })
  if (!_isVNode(content)) {
    const { withRootAttrs } = content as ServerElement

    return withRootAttrs ? withRootAttrs.call(content, added, true) : (content as VNodeChild)
  }
  // An element of React and the like has its own names for props and events. What the renderer gets for them is merged.
  const { type, children, key, props: own } = _hostVNode(content)
  if (typeof type === 'symbol') return content
  if (type === BoundItem) return _createVNode(type, { ...own, added: merge(own.added as Props, added) }, children, key)
  const props = _wrapSpread(merge(own, added))!
  if (children.length > 0 && !('children' in own)) delete props.children

  return _createVNode(type, props, children, key)
}

/**
 * `content` with `added` on it. A list, a fragment, text and data have no one element that could take the props, so they
 * are returned as they are.
 */
export const withProps = (content: unknown, added: Props): VNodeChild => attach(content, added, { merge: mergeAll, bind: bindAll })

/** The same for a ref and attributes only, for a parent that adds no class, style or handler. */
export const withAttributes = (content: unknown, added: Props): VNodeChild =>
  attach(content, added, { merge: mergeAttributes, bind: bindAttributes })
