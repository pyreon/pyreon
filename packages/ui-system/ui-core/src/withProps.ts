/**
 * Props for content that is there already: the element or the component that a parent gets as a child.
 *
 * One rule: what the content sets itself stays. Beyond that, classes are joined, styles are merged property by
 * property, both refs get the element, and both handlers of an event run, the content's own first.
 *
 * An element has three forms. `h()` makes a VNode. The compiler makes an item that builds its element when it is
 * mounted, and on the server HTML. A VNode gets new props, the element of an item gets them at its mount, and the
 * HTML gets them in its first tag.
 */
import type { ClassValue, NativeItem, VNode, VNodeChild } from '@pyreon/core'
import { cx, h, mergeProps, normalizeStyleValue, onMount, toKebabCase } from '@pyreon/core'
import { _createVNode, _isNativeItem, _isVNode, REACTIVE_PROP } from '@pyreon/core/internal'
import { renderEffect } from '@pyreon/reactivity'
import { _applyProps, _setStyle, delegatedPropName } from '@pyreon/runtime-dom'
import { _declareRootDecoration } from '@pyreon/runtime-dom/internal'

type Props = Record<string, unknown>
type Ref = ((el: Element | null) => void) | { current: unknown } | null | undefined
type Handler = ((...args: unknown[]) => unknown) | undefined
/** The HTML of one element on the server (`_ssr` of `@pyreon/runtime-server`), known by its method. */
type ServerElement = { withRootAttrs?: (added: Props, ownStay: true) => VNodeChild }

const HANDLER = /^on[A-Z]/

/** A class or a style may be a function that returns it. */
const now = (value: unknown): unknown => (typeof value === 'function' ? value() : value)

/** `props` with a getter for each live value that the compiler wrote. It reads none of them: a read would subscribe the parent. */
const withGetters = (props: Props): Props => {
  const result: Props = {}
  for (const key of Object.keys(props)) {
    const property = Object.getOwnPropertyDescriptor(props, key)!
    const live = property.value?.[REACTIVE_PROP] === true
    Object.defineProperty(result, key, live ? { get: property.value, enumerable: true, configurable: true } : { ...property, configurable: true })
  }

  return result
}

const canChange = (props: Props, key: string): boolean => {
  const property = Object.getOwnPropertyDescriptor(props, key)

  return property !== undefined && (property.get !== undefined || typeof property.value === 'function')
}

const classKey = (props: Props): string => ('className' in props && !('class' in props) ? 'className' : 'class')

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

const giveTo = (ref: Ref, el: Element | null): void => {
  if (typeof ref === 'function') ref(el)
  else if (ref) ref.current = el
}

/** `own` with what `added` brings. A value that can change stays a getter. */
const merge = (ownProps: Props, addedProps: Props): Props => {
  const own = withGetters(ownProps)
  const added = withGetters(addedProps)
  const props = mergeProps<Props>(added, own)
  // It belongs to the VNode, and the content has one of its own.
  if (!('key' in own)) delete props.key

  const both = (ownKey: string, addedKey: string, make: () => unknown): void => {
    if (!(ownKey in own && addedKey in added)) return
    delete props[addedKey]
    const live = canChange(own, ownKey) || canChange(added, addedKey)
    Object.defineProperty(props, ownKey, {
      ...(live ? { get: make } : { value: make(), writable: true }),
      enumerable: true,
      configurable: true,
    })
  }
  const ownClass = classKey(own)
  const addedClass = classKey(added)
  both(ownClass, addedClass, () => cx([now(own[ownClass]), now(added[addedClass])] as ClassValue[]))
  both('style', 'style', () => mergeStyle(now(added.style), now(own.style)))
  if (own.ref && added.ref) {
    const refs = [own.ref, added.ref] as Ref[]
    props.ref = (el: Element | null) => {
      for (const ref of refs) giveTo(ref, el)
    }
  }
  for (const key in added) {
    if (!HANDLER.test(key) || !(key in own)) continue
    Object.defineProperty(props, key, {
      value: (...args: unknown[]) => {
        const result = (own[key] as Handler)?.(...args)
        const second = (added[key] as Handler)?.(...args)

        return result ?? second
      },
      writable: true,
      enumerable: true,
      configurable: true,
    })
  }

  return props
}

/** What has to be on an element besides its own class and style. An entry ends with the mount of its item. */
const kept = new WeakMap<Node, () => void>()
let watcher: MutationObserver | undefined

/** The declarations of a style, in the words of the browser. A shorthand with a `var()` has no values for its parts. */
const declarations = (style: unknown): [name: string, value: string, priority: string][] => {
  const probe = document.createElement('i')
  _setStyle(probe, style)
  const read = probe.style
  const names = new Set(Array.from(read).filter((name) => read.getPropertyValue(name) !== ''))
  for (const [, name] of read.cssText.matchAll(/([\w-]+):/g)) {
    if (read.getPropertyValue(name!).includes('var(')) names.add(name!)
  }

  return [...names].map((name) => [name, read.getPropertyValue(name), read.getPropertyPriority(name)])
}

/**
 * Keeps the added class and style on an element whose template writes its own. A template writes the whole class again
 * when it changes, and it does not know about ours, so a change of the attribute puts back what is missing.
 */
const dress = (el: HTMLElement, added: Props): (() => void) => {
  const { classList, style } = el
  const addedClass = classKey(added)
  let classes: string[] = []
  let styles = new Map<string, string>()
  const put = (): void => {
    const wanted = cx(now(added[addedClass]) as ClassValue).split(/\s+/).filter(Boolean)
    const gone = classes.filter((name) => !wanted.includes(name))
    if (gone.length > 0) classList.remove(...gone)
    if (wanted.some((name) => !classList.contains(name))) classList.add(...wanted)
    classes = wanted

    const next = new Map<string, string>()
    for (const [name, value, priority] of declarations(now(added.style))) {
      const present = style.getPropertyValue(name)
      // Another value is the element's own.
      if (present !== '' && present !== value && present !== styles.get(name)) continue
      if (present !== value) style.setProperty(name, value, priority)
      next.set(name, value)
    }
    for (const [name, value] of styles) {
      if (!next.has(name) && style.getPropertyValue(name) === value) style.removeProperty(name)
    }
    styles = next
  }
  const stop = renderEffect(put)
  kept.set(el, put)
  watcher ??= new MutationObserver((changes) => {
    for (const target of new Set(changes.map((change) => change.target))) kept.get(target)?.()
  })
  watcher.observe(el, { attributeFilter: ['class', 'style'] })

  return () => {
    kept.delete(el)
    stop()
  }
}

/** A handler for an element that may have one: the element's own runs first. */
const after = (el: Element, key: string, added: Props): Handler => {
  const name = key.slice(2).toLowerCase()
  const own = (el as unknown as Props)[delegatedPropName(name === 'doubleclick' ? 'dblclick' : name)] as Handler

  return (event) => {
    own?.(event)
    ;(added[key] as Handler)?.(event)
  }
}

/** Shows a compiled item with more props on its element. */
const DressedItem = (props: { item: NativeItem; added: Props }): VNodeChild => {
  onMount(() => {
    const el = props.item.el as HTMLElement
    const added = withGetters(props.added)
    const attributes: Props = {}
    for (const key in added) {
      if (key === 'class' || key === 'className' || key === 'style') continue
      if (HANDLER.test(key)) attributes[key] = after(el, key, added)
      else if (key === 'ref' || !el.hasAttribute(key)) {
        Object.defineProperty(attributes, key, Object.getOwnPropertyDescriptor(added, key)!)
      }
    }
    const ends = [_applyProps(el, attributes)]
    if (looks(added)) ends.push(dress(el, added))

    return () => {
      for (const end of ends) end()
    }
  })

  return props.item as unknown as VNodeChild
}

const looks = (props: Props): boolean => 'class' in props || 'className' in props || 'style' in props

/**
 * `content` with `added` on it. A list, a fragment, a portal, text and data have no one element that could take the
 * props, so they are returned as they are.
 */
export const withProps = (content: unknown, added: Props): VNodeChild => {
  if (_isNativeItem(content)) {
    // The server put the class and the style into the tag, which the template does not know.
    if (looks(added)) _declareRootDecoration(content)

    return h(DressedItem, { item: content, added })
  }
  if (!_isVNode(content)) {
    const { withRootAttrs } = content as ServerElement

    return withRootAttrs ? withRootAttrs.call(content, added, true) : (content as VNodeChild)
  }
  const { type, children, key } = content as VNode
  if (typeof type === 'symbol') return content
  const own = (content.props ?? {}) as Props
  if (type === DressedItem) return h(DressedItem, { item: own.item as NativeItem, added: merge(own.added as Props, added) })
  const props = merge(own, added)
  if (children.length > 0 && !('children' in own)) delete props.children

  return _createVNode(type, props, children, key)
}
