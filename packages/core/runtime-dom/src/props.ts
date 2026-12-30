import type { ClassValue, Props } from '@pyreon/core'
import {
  cx,
  isEventHandlerAttr,
  normalizeStyleValue,
  toKebabCase,
} from '@pyreon/core'
import {
  _liveAttr,
  booleanAttr,
  isElementReplacingProp,
  isRefusedName,
  lowerAttrName,
  PROPERTY_ONLY_PROPS,
  renamedAttr,
  safeDomValue,
  SVG_LOWERED_ATTR_RE,
  WRITTEN_CHECKED,
} from '@pyreon/core/internal'

import { batch } from '@pyreon/reactivity'
import { _noopDispose, _rdLabelBinding, _rdNoteTarget, _renderBind } from '@pyreon/reactivity/internal'
import { _ref } from './compiled-ref'
import { DELEGATED_EVENTS, delegatedPropName } from './delegate'
import { _hydration } from './hydration-seam'
import { releaseRef } from './teardown'

type Cleanup = () => void

// Dev-mode gate: see `pyreon/no-process-dev-gate` lint rule for why this
// uses `import.meta.env.DEV` instead of `typeof process !== 'undefined'`.
// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Configurable sanitizer ──────────────────────────────────────────────────

export type SanitizeFn = (html: string) => string

let _customSanitizer: SanitizeFn | null = null

/**
 * Set a custom HTML sanitizer used by `innerHTML` and `sanitizeHtml()`.
 * Overrides both the Sanitizer API and the built-in fallback.
 *
 * @example
 * // With DOMPurify:
 * import DOMPurify from "dompurify"
 * setSanitizer((html) => DOMPurify.sanitize(html))
 *
 * // With sanitize-html:
 * import sanitize from "sanitize-html"
 * setSanitizer((html) => sanitize(html))
 *
 * // Reset to built-in:
 * setSanitizer(null)
 */
export function setSanitizer(fn: SanitizeFn | null): void {
  _customSanitizer = fn
}

// ─── Default sanitizer SEAM ─────────────────────────────────────────────────
// The fallback allowlist sanitizer (~100 tag strings + the sanitize walker)
// lives in ./sanitizer and REGISTERS itself here — apps that never use the
// sanitized `innerHTML` prop (or `sanitizeHtml()`) tree-shake all of it.
// @pyreon/vite-plugin auto-injects the registration import when a module's
// source uses `innerHTML`; non-Vite consumers add
// `import '@pyreon/runtime-dom/sanitizer'` once (the throw below names the
// fix). `dangerouslySetInnerHTML` stays raw (React semantics) and never
// needs the sanitizer.
let _defaultSanitizer: SanitizeFn | null = null

/** @internal Registered by ./sanitizer at module load. */
export function _setDefaultSanitizer(fn: SanitizeFn): void {
  _defaultSanitizer = fn
}

export function sanitizeHtml(html: string): string {
  if (_customSanitizer) return _customSanitizer(html)
  if (_defaultSanitizer) return _defaultSanitizer(html)
  throw new Error(
    "[Pyreon] The sanitized `innerHTML` prop (or sanitizeHtml()) needs a sanitizer. " +
      "Add `import '@pyreon/runtime-dom/sanitizer'` once (auto-injected by @pyreon/vite-plugin), " +
      'or register your own via setSanitizer((html) => ...). ' +
      '`dangerouslySetInnerHTML` bypasses sanitization and needs neither.',
  )
}



// Matches onClick, onInput, onMouseEnter, etc.
export const EVENT_RE = /^on[A-Z]/

/**
 * Apply all props to a DOM element.
 * Returns a single chained cleanup (or null if no props need teardown).
 * Uses for-in instead of Object.keys() to avoid allocating a keys array.
 *
 * `skipKey` excludes ONE prop from this pass — used by mountElement /
 * hydrateElement to defer `<select value>` until after children exist
 * (see `applySelectValueProp`).
 */
export function applyProps(el: Element, props: Props, skipKey?: string): Cleanup | null {
  let first: Cleanup | null = null
  let cleanups: Cleanup[] | null = null
  for (const key in props) {
    if (key === 'key' || key === 'ref' || key === 'children' || key === skipKey) continue
    // Getter-shaped descriptors come from `makeReactiveProps` unwrapping
    // compiler-emitted `_rp(() => signal())`. A plain `props[key]` read would fire
    // the getter once at mount and store the resolved value, breaking
    // signal-driven reactivity. So a getter goes to `applyProp` as what it is, an
    // accessor: read inside the binding, and resolved once more when its value is
    // itself an accessor (a helper object's `{ tabIndex: () => 0 | -1 }` behind a
    // getter). A handler's getter is read when the event fires (`_liveAttr`).
    const c = applyProp(
      el,
      key,
      Object.getOwnPropertyDescriptor(props, key)?.get
        ? _liveAttr(key, () => (props as Record<string, unknown>)[key])
        : props[key],
    )
    if (c) {
      if (!first) {
        first = c
      } else if (!cleanups) {
        cleanups = [first, c]
      } else {
        cleanups.push(c)
      }
    }
  }
  if (cleanups)
    return () => {
      for (const c of cleanups) c()
    }

  return first
}

/**
 * Template-path spread entry — the compiled `<div {...props}>` on a BARE DOM
 * element lowers to `_applyProps(el, props)`, which is THIS function.
 *
 * `applyProps` deliberately SKIPS `ref` (it's not a DOM attribute), and the
 * h()/hydrate paths (`mountElement` / `hydrateElement`) wire `ref` themselves
 * AFTER calling `applyProps`. But the compiled template path has no such
 * companion step — so a `ref` living inside a spread object (`getDayProps()`
 * returning `{ ref, ... }`, `useElementSize`'s measured ref, etc.) was
 * SILENTLY DROPPED on the compiled path while working on the h() path every
 * unit test uses. Symptoms: focus registries never populate (roving-focus
 * dead), measured refs read 0. See anti-patterns "ref inside a spread on a
 * bare DOM element".
 *
 * This wrapper closes that h()/compiled divergence: `applyProps` for every
 * real attribute + wire the spread's `ref` exactly as the direct
 * `<div ref={fn}>` codegen and `mountElement` do. `mountElement` / `hydrate`
 * call the internal `applyProps` (NOT this), so they never double-fire.
 *
 * The returned cleanup disposes the spread's reactive bindings + nulls the
 * ref. The compiler CAPTURES it (`const __dN = _applyProps(...)`), and
 * `bindSpread` (below) manages it for a call in a spread, so `<div {...props}>`
 * is fully torn down on unmount.
 */
export function applyPropsWithRef(el: Element, props: Props, deferRef?: 1): DeferredRefCleanup {
  // A nullish spread source is legal JSX (`{...(cond ? obj : null)}`,
  // `{...(x ?? undefined)}`) — `applyProps(el, null)` is itself a no-op
  // (`for…in null`), but the `.ref` read below would throw. Bail early.
  if (props == null && !deferRef) return NOOP_CLEANUP
  // A spread can write content (`dangerouslySetInnerHTML`) at its attribute
  // position, before `_setChild` claims a #4599 region: user code (see
  // `_hydration.hide`). A nullish source runs nothing. Its ref runs later, from
  // the ref tail (#4764).
  let cleanup: Cleanup | null = null
  if (props != null) {
    _hydration.hide?.(el)
    cleanup = applyProps(el, props)
  }
  const ref = (props as { ref?: RefCallback | RefObject } | null)?.ref
  // DEFERRED REF (#4764): the compiler passes `1` and calls `.r()` from the
  // template's ref tail, after the element's children and the template's
  // attribute effects, where a literal `ref` runs too, as on the h() path.
  // `.r()` applies the ref and returns its disposer.
  if (deferRef) {
    const c: DeferredRefCleanup = () => cleanup?.()
    c.r = () => _ref(el, ref)
    return c
  }
  // ALWAYS return a function (never null): the compiler CAPTURES this as a
  // template disposer (`const __dN = _applyProps(...)`) and calls `__dN()`
  // unconditionally — the same contract as `_bind`/`_bindText`/`_bindDirect`. A
  // static-only spread with no `ref` yields a null result, so hand back the
  // shared no-op rather than null (which would throw).
  if (!ref) return cleanup ?? NOOP_CLEANUP
  if (typeof ref === 'function') ref(el)
  else ref.current = el

  return () => {
    cleanup?.()
    releaseRef(ref)
  }
}

/** A spread's cleanup; with a deferred ref, `.r()` applies the ref (#4764). */
type DeferredRefCleanup = Cleanup & { r?: () => Cleanup }
const NOOP_CLEANUP: DeferredRefCleanup = () => {}
type RefCallback = (el: Element | null) => void
type RefObject = { current: Element | null }

/**
 * The live half of a DYNAMIC spread, `<div {...make()}>`: `_liveSpread` starts
 * it from the element's ref. Code compiled before 0.60 calls it as `_bindSpread`
 * from a template.
 *
 * A dynamic spread source can return a different props object when its own
 * dependencies change, so applying must RE-RUN. A `renderEffect` re-runs
 * `applyPropsWithRef` on those changes; the previous run's cleanup is disposed
 * BEFORE each re-apply (no accumulation), and the returned disposer stops the
 * effect + disposes the last cleanup. `_bind`/`renderEffect` don't open an
 * `onCleanup` window, so the cleanup is threaded EXPLICITLY here rather than
 * via `onCleanup` — hence a dedicated helper instead of inlining the call in
 * the compiled `_bind`. Result: a dynamic spread's reactive props AND its ref
 * are fully torn down on unmount, matching the static-spread path.
 */
export function bindSpread(el: Element, getProps: () => Props, deferRef?: 1): DeferredRefCleanup {
  let inner: Cleanup | null = null
  let ref: unknown
  let refOff: Cleanup | null = null
  // Not armed until `.r()` when the compiler defers the ref (#4764); armed,
  // every re-apply re-wires the current object's ref, as before.
  let armed = !deferRef
  // What is written now, by `contentOf`.
  let written = new Map<string, unknown>()
  const wire = () => {
    refOff?.()
    refOff = _ref(el, ref)
  }
  const stop = _renderBind(() => {
    // Read first: a throw keeps the attributes that are there.
    const props = getProps()
    inner?.()
    if (props != null) _hydration.hide?.(el)
    const attrs: Props = {}
    copyAttrs(attrs, props ?? {})
    // A name the new object no longer has goes, as `undefined` by name does.
    const gone: Props = {}
    for (const name of written.keys()) if (!Object.hasOwn(attrs, name)) gone[name] = undefined
    applyProps(el, gone)
    // A value that is written already stays as it is.
    const now = new Map<string, unknown>()
    for (const name of Object.keys(attrs)) {
      const own = Object.getOwnPropertyDescriptor(attrs, name)!
      now.set(name, own.get ? {} : contentOf(name, own.value))
      if (written.has(name) && Object.is(written.get(name), now.get(name))) delete attrs[name]
    }
    written = now
    inner = applyProps(el, attrs)
    const next = (props as { ref?: unknown } | null)?.ref
    if (next !== ref) {
      ref = next
      if (armed) wire()
    }
  })
  if (process.env.NODE_ENV !== 'production') _rdLabelBinding(stop, 'attr', el, '...spread', null)
  const d: DeferredRefCleanup = () => {
    stop()
    inner?.()
    refOff?.()
  }
  d.r = () => {
    armed = true
    wire()
    return NOOP_CLEANUP
  }

  return d
}

/**
 * Deferred `<select value>` application (PZ-09) — applies the `value` prop
 * with the SAME descriptor-aware reactive dispatch `applyProps` uses, as a
 * separate POST-CHILDREN pass. `select.value` is a DOM property whose
 * assignment selects a matching <option>; assigned before the options exist
 * (the pre-fix order — applyProps ran before mountChildren) the value is
 * silently dropped and the first option stays selected. A reactive accessor
 * gets its `renderEffect` created here so the EAGER INITIAL run also sees
 * the options. mountElement / hydrateElement exclude `value` from the main
 * applyProps pass for <select> (via `skipKey`) and call this after children
 * are in place. Matches React's `postMountWrapper` / Solid's `Properties`
 * handling. `value == null` keeps applyStaticProp's removeAttribute no-op —
 * an option's own `selected` attribute is never clobbered by an absent value.
 */
export function applySelectValueProp(el: Element, props: Props): Cleanup {
  let isWritten: ((value: unknown) => boolean) | undefined
  // One binding for every shape: a compiler getter and an accessor are read
  // (and tracked) inside it, a static value is applied once.
  const d = _renderBind(() => {
    // An accessor's result may be an accessor too, as in `applyProp`;
    // `applyValueProp` calls that one.
    const value = (props as Record<string, unknown>).value
    const now = typeof value === 'function' ? (value as () => unknown)() : value
    isWritten ??= (value as SpreadAccessor | null | undefined)?._spread?.()
    if (!isWritten?.(now)) applyValueProp(el, now)
  })
  // Dev: the setter names the binding; drop the creation site (this file).
  if (process.env.NODE_ENV !== 'production') _rdLabelBinding(d, null, null, undefined, null)
  return d
}

/**
 * An accessor of `_liveSpread`. It runs again with every change of the spread,
 * not only its own, so its binding asks before it writes: `_spread()` gives each
 * binding its own memory of what is written.
 */
export interface SpreadAccessor {
  (): unknown
  _spread?: () => (value: unknown) => boolean
}

/**
 * Copies own properties. A getter stays one and reads the object it belongs to.
 * `className` is `class`, so that the last of the two decides and one that goes
 * away does not clear the other.
 */
export function copyAttrs(to: Props, from: Props, names = Object.keys(from)): void {
  for (const name of names) {
    const own = Object.getOwnPropertyDescriptor(from, name)
    Object.defineProperty(to, name === 'className' ? 'class' : name, {
      ...(own?.get ? { get: () => from[name] } : { value: from[name], writable: true }),
      enumerable: true,
      configurable: true,
    })
  }
}

/**
 * What tells an attribute's value from the one before: the value itself, or
 * what an object says that a call makes anew each time (`class`, `style`, HTML).
 * Any other object equals nothing, since it may have changed inside, and so does
 * a function: its binding ended with the object it came in.
 */
export function contentOf(key: string, value: unknown): unknown {
  if (Object(value) !== value) return value
  if (typeof value === 'function') return {}
  if (key === 'class') return cx(value as ClassValue)
  if (key === 'dangerouslySetInnerHTML') return contentOf('', (value as { __html: unknown }).__html)
  if (key !== 'style') return {}
  // The same keys that `writeStyle` writes, inherited ones too.
  let text = ''
  for (const name in value as object) text += `${name}\0${(value as Record<string, unknown>)[name]}\0`

  return text
}

/**
 * Apply a single prop.
 *
 * - `onXxx` → addEventListener
 * - `() => value` (non-event function) → reactive via effect
 * - anything else → static attribute / DOM property
 */
/**
 * `onPointerDown` -> `pointerdown`. Multi-word DOM event names are
 * all-lowercase, so lowercase the WHOLE name, not just the first letter — that
 * bug silently dropped delegation for every multi-word event, attaching
 * `addEventListener('pointerDown', …)` which never fires. `onDoubleClick` is
 * `dblclick`, the one name that differs (the compiler's `event-names.ts`).
 * Shared by `applyEventProp` and `makeEventBinder` so the two can't drift.
 */
function eventNameOf(key: string): string {
  const name = key.slice(2).toLowerCase()

  return name === 'doubleclick' ? 'dblclick' : name
}

/**
 * `undefined`/`null` are legitimate — the conditional handler pattern
 * `<button onClick={cond ? handler : undefined}>`. Warn only for
 * actually-wrong types (strings, numbers, objects), which indicate a real
 * caller bug such as `onClick={someSignal()}` returning a value. Shared by
 * `applyEventProp` and `makeEventBinder`.
 */
function warnNonFunctionHandler(key: string, value: unknown): void {
  if (process.env.NODE_ENV !== 'production' && value != null) {
    console.warn(
      `[Pyreon] Event handler "${key}" received a non-function value (${typeof value}). ` +
        `Expected a function. Did you mean ${key}={() => ...}?`,
    )
  }
}

/**
 * Bind an event handler (onClick → "click") with batching + delegation support.
 */
function applyEventProp(el: Element, key: string, value: unknown): Cleanup | null {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.applyEvent')
  if (typeof value !== 'function') {
    warnNonFunctionHandler(key, value)
    return null
  }
  const eventName = eventNameOf(key)
  const handler = value as EventListener

  if (DELEGATED_EVENTS.has(eventName)) {
    const prop = delegatedPropName(eventName)
    ;(el as unknown as Record<string, unknown>)[prop] = (e: Event) => batch(() => handler(e))
    return () => {
      ;(el as unknown as Record<string, unknown>)[prop] = undefined
    }
  }

  const batched: EventListener = (e) => batch(() => handler(e))
  el.addEventListener(eventName, batched)

  return () => el.removeEventListener(eventName, batched)
}

/**
 * Precompiled event binder for a FIXED `onXxx` key — the plan-specialization
 * companion to `applyEventProp`. Returns `null` when `key` is not an event
 * prop (the caller then classifies it as a non-event op).
 *
 * `applyEventProp` re-derives the event name (two string allocations) and
 * re-probes the delegation set on EVERY call; a hydration row plan applies the
 * SAME key to N structurally-identical rows, so the binder hoists that
 * derivation to plan-build time and leaves a monomorphic per-row body that is
 * byte-equivalent to `applyEventProp`'s post-normalization tail: same
 * delegated-expando slot, same `batch()` wrapping, same non-function warning
 * (via the shared `warnNonFunctionHandler` / `eventNameOf` helpers), same
 * cleanup shape. Locked by the equivalence specs in
 * `tests/make-event-binder.test.tsx`.
 */
export function makeEventBinder(
  key: string,
): ((el: Element, value: unknown) => Cleanup | null) | null {
  if (!EVENT_RE.test(key)) return null
  const eventName = eventNameOf(key)
  if (DELEGATED_EVENTS.has(eventName)) {
    const prop = delegatedPropName(eventName)
    return (el, value) => {
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.applyEvent')
      if (typeof value !== 'function') {
        warnNonFunctionHandler(key, value)
        return null
      }
      const handler = value as EventListener
      ;(el as unknown as Record<string, unknown>)[prop] = (e: Event) => batch(() => handler(e))

      return () => {
        ;(el as unknown as Record<string, unknown>)[prop] = undefined
      }
    }
  }

  return (el, value) => {
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.applyEvent')
    if (typeof value !== 'function') {
      warnNonFunctionHandler(key, value)
      return null
    }
    const handler = value as EventListener
    const batched: EventListener = (e) => batch(() => handler(e))
    el.addEventListener(eventName, batched)

    return () => el.removeEventListener(eventName, batched)
  }
}

/**
 * Bind ONE event handler through the CANONICAL event path
 * (`applyEventProp` — the same delegation, batching, and exact
 * `onXxx`→event-name normalization every compiler-emitted handler
 * uses). PR 2 of the partial-collapse build (open-work #1): a
 * collapsed-with-handler site (`_rsCollapseH`) re-attaches the residual
 * handlers `detectPartialCollapsibleShape` (compiler PR 1) peeled off.
 * Contract-consistent BY CONSTRUCTION — it IS `applyEventProp`, not a
 * re-implementation — so a partially-collapsed `<Button onClick=…>`
 * behaves byte-identically to the 5-layer mount it replaced (same
 * delegated-event prop slot, same `batch()` wrapping, same cleanup).
 */
export function _bindEvent(el: Element, key: string, handler: unknown): Cleanup | null {
  return applyEventProp(el, key, handler)
}

/**
 * Sink for a single prop's CALLED value (always a primitive / object /
 * `null` — never a function). Called both directly for static values and
 * from the reactive `renderEffect` for accessor-bound values.
 *
 * NOTE on architecture: extracting the special-cased sinks
 * (`innerHTML` / `dangerouslySetInnerHTML`) into this single dispatch
 * function ensures every prop kind goes through the same reactive
 * wrapping at `applyProp`'s entry. Previously each special case had its
 * own early-return branch that needed to remember to handle function
 * values; missing the dance once meant the closure was stringified and
 * set as literal text. The structural fix (one reactive-wrap, then
 * dispatch) eliminates the entire bug class.
 */
// ─── dangerouslySetInnerHTML hydration adoption ─────────────────────────────
// During hydration, the server-rendered children of an element carrying
// `dangerouslySetInnerHTML` ARE the parse of `__html` — re-assigning
// `el.innerHTML` would only replace byte-identical DOM with freshly parsed
// nodes, destroying identity (focus, selection, third-party listeners) and
// re-doing work the server already paid for. React's semantics exactly: during
// hydration the prop's server DOM is TRUSTED wholesale, with NO string
// comparison — innerHTML serialization round-trips differ (entity encoding,
// attribute quoting), so an equality check would false-negative on identical
// content; React compares nothing, and neither do we. A client `__html` that
// GENUINELY differs from the server's shows the server content until the first
// reactive update — React's trade, accepted deliberately.
//
// The registry answers the three module-level-collection questions:
//  (1) EVICTION — weak keys, consumed (deleted) by the very next
//      `applyDangerousHtml` call on the element, which the marking paths
//      guarantee runs synchronously in the same hydration pass (the compiled
//      bind's `_setHtml` line / `applyProps`' dsi branch). Steady state: empty.
//  (2) CLEANUP CONTRACT — delete-on-consume by identity; a mark orphaned by a
//      bind that threw pins nothing (WeakSet).
//  (3) EXERCISED — every adoption spec in
//      `tests/innerhtml-hydration-adoption.test.tsx` goes through mark+consume.
// Backing-table high-water (the catalogued WeakSet hazard) is bounded by the
// page's innerHTML-element count (~dozens), not per-row workload.
const _adoptedHtmlEls = new WeakSet<Element>()

/** Hydration paths mark an element whose server children are the parse of its
 *  `dangerouslySetInnerHTML` payload; the next write to it is skipped once. */
export function _markAdoptedHtmlEl(el: Element): void {
  _adoptedHtmlEls.add(el)
}

/**
 * Single sink for `dangerouslySetInnerHTML` (raw — developer owns
 * sanitization, same as React). Exported to the compiler as `_setHtml`, so the
 * compiled template path and the h()/spread path normalize identically AND
 * share the hydration-adoption skip: the FIRST application to a marked
 * (adopted) element trusts the server DOM and writes nothing; every later
 * application — a reactive re-run, a post-hydration flip, all of CSR — assigns
 * as before.
 */
export function applyDangerousHtml(el: Element, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', 'innerHTML')
  // A function is an accessor, as on the h() path (`applyProp`'s function
  // branch). Resolved BEFORE the adoption skip below: inside a reactive binding
  // the read must happen on the first run too, or the binding tracks nothing
  // and never re-runs.
  if (typeof value === 'function') {
    value = (value as () => unknown)()
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', 'innerHTML')
  }
  if (_adoptedHtmlEls.has(el)) {
    // Hydration adoption: the server children ARE the parse of __html.
    _adoptedHtmlEls.delete(el)
    return
  }
  const v = value as { __html: string } | null | undefined
  ;(el as HTMLElement).innerHTML = v?.__html ?? ''
}

function applyStaticProp(el: Element, key: string, value: unknown): void {
  if (process.env.NODE_ENV !== 'production')
    _rdNoteTarget(
      el,
      key === 'class' || key === 'className' ? 'class' : key === 'style' ? 'style' : key === 'innerHTML' || key === 'dangerouslySetInnerHTML' ? 'prop' : 'attr',
      key,
    )
  if (process.env.NODE_ENV !== 'production' && typeof value === 'function') {
    // Defensive: function values must be unwrapped via `renderEffect` before
    // reaching here. Seeing one means a new special-case branch upstream skipped
    // the reactive wrap — the bug class the structural refactor eliminated.
    console.warn(
      `[Pyreon] applyStaticProp received a function for "${key}". ` +
        `This likely means a new special-cased prop sink in applyProp() ` +
        `bypassed the reactive-wrap path. The closure would be stringified ` +
        `and set as a literal value. Verify the dispatch in applyProp().`,
    )
  }

  // innerHTML — sanitized by the app's own sanitizer when one is registered
  // (`setSanitizer`: its policy holds in every browser), else by the browser's
  // Sanitizer API, else by the fallback allowlist sanitizer.
  if (key === 'innerHTML') {
    const html = String(value ?? '')
    if (!_customSanitizer && typeof (el as HTMLElement & { setHTML?: (h: string) => void }).setHTML === 'function') {
      ;(el as HTMLElement & { setHTML: (h: string) => void }).setHTML(html)
    } else {
      ;(el as HTMLElement).innerHTML = sanitizeHtml(html)
    }

    return
  }

  // dangerouslySetInnerHTML — intentionally raw, developer owns sanitization
  // (same as React). The name itself is the warning — React doesn't log,
  // neither should we.
  if (key === 'dangerouslySetInnerHTML') {
    applyDangerousHtml(el, value)
    return
  }

  // The names of an object arrive here (`h()`, a spread), and data can have a field that is no name for an attribute:
  // `first name`, or `2024` in the browsers that keep to the names of XML. The browser says which, and the element is
  // rendered without it. The compiled sinks need no such catch: their names are written in JSX.
  try {
    setStaticProp(el, key, value)
  } catch (error) {
    if ((error as Error | undefined)?.name !== 'InvalidCharacterError') throw error
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] Left out the attribute "${key}": the browser refuses this name. ` +
          'Pass only the fields of your data that are attributes, or give the value a name like "data-year".',
      )
    }
  }
}

// `runtime.applyProp` fires for EVERY prop key including events; `runtime.applyEvent`
// only for `on*` — a strict subset, so don't treat them as disjoint. Useful
// ratios: applyEvent/applyProp = handler density; the difference = attr density.
export function applyProp(el: Element, key: string, value: unknown): Cleanup | null {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.applyProp')
  // Event listener: onClick → "click"
  if (EVENT_RE.test(key)) return applyEventProp(el, key, value)
  // Refused NAMES before the binding below, which calls a function value: a
  // handler under a lowercase name (`onclick: fn`) must not run at mount.
  if (isBlockedName(el, key, value)) return null

  // Reactive prop — a function value is an accessor closure (the JSX compiler
  // emits `prop={someExpr(signal())}` as a thunk so the prop tracks the signal).
  // Wrapped in `renderEffect` ONCE here, before any prop-kind dispatch, so EVERY
  // sink gets the same reactive treatment; previously special-cased sinks
  // (innerHTML etc.) early-returned past this wrap and stringified the closure.
  // renderEffect rather than effect since mountElement's cleanup array owns the
  // lifecycle.
  if (typeof value === 'function') {
    const isWritten = (value as SpreadAccessor)._spread?.()
    const d = _renderBind(() => {
      // The accessor's RESULT can itself be an accessor. The compiler inlines a
      // prop-derived function-valued const at its use site, so
      // `const tabIndexFor = () => …` passed as `tabIndex={tabIndexFor}` on a
      // spread element arrives here as `() => (() => …)`. Unresolved, the inner
      // closure reached `applyStaticProp` and `el.tabIndex = fn` coerced it to 0
      // on EVERY item, breaking roving tabindex in Radio / Tabs /
      // SegmentedControl. The getter branch in `applyProps` and the compiled
      // `_setAttr` already resolve this second level; this is the same rule.
      let resolved = (value as () => unknown)()
      if (typeof resolved === 'function') resolved = (resolved as () => unknown)()
      if (!isWritten?.(resolved)) applyStaticProp(el, key, resolved)
    })
    // Dev: the setter names the binding; drop the creation site (this file).
    if (process.env.NODE_ENV !== 'production') _rdLabelBinding(d, null, null, undefined, null)
    return d
  }

  applyStaticProp(el, key, value)

  return null
}

type Declarations = ReadonlyMap<string, string>

// The declarations an element's last-applied style object set, so a reactive
// style going from `{ color, fontSize }` to `{ color }` removes the stale
// `fontSize`. React/Vue/Solid all do this diff.
const _prevStyleKeys: WeakMap<HTMLElement, Declarations> = new WeakMap()

/** The record of a write that set nothing. Shared, so nothing may be added to it. */
const NO_KEYS: Declarations = new Map()

// Skip-if-equal cache for the STRING style path (the sibling of
// `applyClassProp`'s getAttribute compare). A class guard can compare the
// live attribute against the resolved value directly because setAttribute
// stores it verbatim — `el.style.cssText` readback is NORMALIZED by the
// engine (whitespace, casing, shorthand expansion), so it never equals the
// input string and a readback-only compare would never skip. We therefore
// cache BOTH the last string this function wrote (`raw`) and what the
// declaration serialized to right after that write (`css`). A re-emit skips
// only when the source string is unchanged AND the live declaration still
// serializes to what our write produced — so an EXTERNAL style mutation
// between identical emits invalidates the skip and the framework write goes
// through, mirroring applyClassProp's live-DOM-compare philosophy rather
// than trusting a write-only expando. Entries die with their element
// (WeakMap, same shape as `_prevStyleKeys`); the object-style path is
// deliberately untouched — a stale entry left behind by a string→object
// transition is self-correcting, because the object writes change the
// declaration and the `css` readback compare then fails.
//
// The readback is LAZY (`css: null` until needed). Serializing the declaration
// is the expensive half of a style write, and most writes never consult it: a
// style set once at mount is never re-emitted, and a reactive style whose value
// changes (a list row's `transform`) is written again regardless. So a write
// records only `raw`; the first re-emit of an UNCHANGED string writes once more
// (exactly what happened before whenever the compare failed) and records the
// serialization, and later identical re-emits skip as before. Measured in real
// Chromium on a virtual list's scroll jump: this readback was most of
// `applyStyleProp`'s ~21% share of the op.
const _prevStyleText: WeakMap<HTMLElement, { raw: string; css: string | null }> = new WeakMap()

/**
 * A style write the compiler proved runs ONCE (outside any reactive binding),
 * exported as `_setStyleOnce`. A string goes straight to `cssText`: the
 * skip-if-equal cache in `applyStyleProp` exists to let a RE-RUN skip, and
 * recording it costs a full `cssText` readback (a serialization of the whole
 * declaration) on every element — paid at mount by every templated element
 * with a computed static style, for a write that can never be repeated. Any
 * other value takes the normal path.
 */
export function applyStyleOnce(el: HTMLElement, value: unknown): () => void {
  if (typeof value === 'string') {
    el.style.cssText = value
    return _noopDispose
  }
  // A function is an accessor (`style={styleOf}` with `const styleOf = () => …`,
  // a helper param, a function-valued prop). No enclosing binding re-runs this
  // call, so bind it live — the h() path wraps a function prop in a
  // `renderEffect` too (#5182). The binding is TEMPLATE-owned: its disposer is
  // returned for the compiled template's cleanup (see `applyAttrStatic`).
  if (typeof value === 'function') return _renderBind(() => applyStyleProp(el, value))
  applyStyleProp(el, value)
  return _noopDispose
}

/**
 * Apply a style prop (string or object). Exported as `_setStyle` for the
 * compiler's template fast path so a compiled style binding normalizes
 * values identically to the `applyProp` path (string → cssText; object →
 * per-property setProperty with kebab-casing + `normalizeStyleValue`
 * number→px + stale-key removal; null → clear).
 */
export function applyStyleProp(el: HTMLElement, value: unknown): void {
  // A function is an accessor, as on the h() path. Inside a reactive binding
  // the call runs in its tracked frame, so the style stays live (#5182).
  if (typeof value === 'function') {
    // Dev: note the target before the accessor's reads too (#4446).
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'style')
    value = (value as () => unknown)()
  }
  writeStyle(el, value)
}

/**
 * The styles in `page` are the ones of the SERVER: whatever the app writes to
 * such an element first replaces its style, as if `writeStyle` had written a
 * string before. Only the hydration of a page calls it, before the app writes
 * anything. So a width that an `onMount` sets stays, and an app that only mounts
 * does not have this code.
 */
export function _noteServerStyles(page: ParentNode): void {
  // An element with a record of its own is in a part of the page that runs already.
  for (const el of page.querySelectorAll<HTMLElement>('[style]')) if (!_prevStyleKeys.has(el)) _prevStyleText.set(el, { raw: '', css: null })
}

/**
 * The declarations of a style object, by their CSS names. A value of `null`,
 * `undefined` or a boolean (`{ background: isActive && 'x' }`) unsets its
 * property at once, also one that somebody else has set.
 */
function readDeclarations(styles: Record<string, unknown>, style: CSSStyleDeclaration): Declarations {
  const all = new Map<string, string>()
  for (const key in styles) {
    const name = key.startsWith('--') ? key : toKebabCase(key)
    const value = styles[key]
    if (value == null || typeof value === 'boolean') style.removeProperty(name)
    else all.set(name, normalizeStyleValue(key, value))
  }

  return all
}

/** `setProperty` takes `!important` as an argument of its own, and ignores a value that has it. */
export function _setDeclaration(style: CSSStyleDeclaration, name: string, css: string): void {
  const plain = css.includes('!') ? css.replace(/!\s*important\s*$/i, '') : css
  style.setProperty(name, plain, plain === css ? '' : 'important')
}

function writeStyle(el: HTMLElement, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'style')
  if (typeof value === 'string') {
    // Skip-if-equal: reactive style effects re-run with unchanged output, and
    // an unconditional cssText assign is a full parse + style invalidation
    // even when nothing changed. See `_prevStyleText` above for why the
    // guard compares a cached last-written pair instead of readback alone.
    const cached = _prevStyleText.get(el)
    if (cached !== undefined && cached.raw === value) {
      if (cached.css !== null && el.style.cssText === cached.css) return
      // Same source string, no verified serialization yet (or an external
      // mutation since): write it again and record what it serializes to, so
      // the next identical emit can skip.
      el.style.cssText = value
      cached.css = el.style.cssText
      _prevStyleKeys.delete(el)

      return
    }
    // cssText replaces everything — drop any tracked object-mode keys.
    el.style.cssText = value
    if (cached !== undefined) {
      cached.raw = value
      cached.css = null
    } else {
      _prevStyleText.set(el, { raw: value, css: null })
    }
    _prevStyleKeys.delete(el)

    return
  }

  // Anything but a string replaces a STRING declaration this function last wrote:
  // `style={c ? 'color:red' : undefined}` and `style={c ? 'color:red' : { width: 1 }}`
  // both kept `color: red` forever, because the string branch tracks its text only
  // for the skip-if-equal compare. The cache is dropped too, so that the next string
  // is written. Never otherwise: a style set by someone else is not ours to wipe.
  if (_prevStyleText.delete(el)) el.removeAttribute('style')

  const { style } = el
  const prev = _prevStyleKeys.get(el)
  // `undefined`, `null` and the `false` of `on() && {…}` are an object of nothing.
  const next = typeof value === 'object' && value !== null ? readDeclarations(value as Record<string, unknown>, style) : NO_KEYS
  // What goes, goes first: removing `margin` takes a `margin-top` along.
  if (prev) for (const name of prev.keys()) if (!next.has(name)) style.removeProperty(name)
  for (const [name, css] of next) _setDeclaration(style, name, css)
  if (prev !== next) _prevStyleKeys.set(el, next)
}

// Exported as `_setClass` for the compiler's template class binding — the SAME
// SVG-safe normalizer the `h()` path uses, so the two can't diverge.
// `setAttribute('class', …)` works on BOTH HTML and SVG, whereas the compiler's
// old inline `el.className = …` THROWS on a real SVGElement (`className` there
// is a read-only `SVGAnimatedString`) — which is why flow edges rendered nothing
// once `_tpl` gave them the correct SVG namespace.
export function applyClassProp(el: Element, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'class')
  // A function is an accessor, as on the h() path; `cx` would read it as an
  // empty object and write `class=""`. Inside a reactive binding the call runs
  // in its tracked frame, so the class stays live (#5182).
  if (typeof value === 'function') {
    value = (value as () => unknown)()
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'class')
  }
  const resolved = (typeof value === 'string' ? value : cx(value as ClassValue)) || ''
  // Dev: `cx` calls accessor values (`{ on: isOn }`); report the write again
  // after those reads so they are attributed to this element (#4446). Every
  // setter that reads (an accessor value, a `cx` entry) re-notes after it.
  if (process.env.NODE_ENV !== 'production' && typeof value !== 'string') _rdNoteTarget(el, 'class')
  // Skip-if-equal: reactive class effects re-run with unchanged output, and
  // hydration-adoption's initial run writes the value the SSR attr already
  // holds — a getAttribute compare is far cheaper than a setAttribute
  // (attr-mutation bookkeeping) for those. PRESENCE is part of the contract
  // (an empty resolved value still materializes `class=""` — [class]
  // selectors distinguish it), so absent (null) ≠ '' and the first empty
  // write still happens.
  if (el.getAttribute('class') !== resolved) el.setAttribute('class', resolved)
}

const XHTML_NS = 'http://www.w3.org/1999/xhtml'

/**
 * The HTML parser's "adjust foreign attributes" table (HTML Standard
 * §13.2.6.5), which is the ONLY reason a qualified attribute name ever
 * acquires a namespace in an HTML document.
 *
 * It is a CLOSED list, not a prefix rule, and that distinction is load-bearing:
 * measured in Chromium, `xlink:href` parses into the XLink namespace with
 * localName `href`, while `xlink:custom` and `xml:base` — same prefixes — stay
 * NULL-namespace with the colon in their localName. Deriving the namespace from
 * the prefix would therefore disagree with the parser on exactly the names
 * nobody tests.
 *
 * Why this has to exist at all: the two ways an attribute reaches the DOM do
 * NOT agree by themselves.
 *
 *  • Parsed (SSR bytes, and the compiled template path — `_tpl` builds through
 *    `innerHTML`) — the parser runs this table, so `<use xlink:href="#i">`
 *    becomes an XLink-namespaced `href` and the sprite renders.
 *  • Assigned (`setAttribute('xlink:href', …)`, which every runtime path used)
 *    — creates a NULL-namespace attribute whose localName is the literal
 *    string `xlink:href`. An SVG `<use>` ignores it: measured in Chromium,
 *    `href.baseVal === ''` and `getBBox().width === 0` where the parsed form
 *    gives `'#icon'` and `100`.
 *
 * So a static sprite worked and a dynamic one did not, on the same element, in
 * the same app — and a server-rendered page silently disagreed with its own
 * client mount. Resolving the namespace here makes the assigned form reproduce
 * the parsed form byte-for-byte (verified across the whole table: same
 * `namespaceURI`, `localName`, `prefix` and `name`).
 *
 * Applied ONLY in foreign content, because the parser applies it only there:
 * `<p xml:lang="cs">` in HTML context parses to a null namespace, and
 * `setAttribute` already produces exactly that. Adding a namespace for HTML
 * elements would CREATE the divergence this closes.
 */
const FOREIGN_ATTR_NS: Record<string, string> = {
  'xlink:actuate': 'http://www.w3.org/1999/xlink',
  'xlink:arcrole': 'http://www.w3.org/1999/xlink',
  'xlink:href': 'http://www.w3.org/1999/xlink',
  'xlink:role': 'http://www.w3.org/1999/xlink',
  'xlink:show': 'http://www.w3.org/1999/xlink',
  'xlink:title': 'http://www.w3.org/1999/xlink',
  'xlink:type': 'http://www.w3.org/1999/xlink',
  'xml:lang': 'http://www.w3.org/XML/1998/namespace',
  'xml:space': 'http://www.w3.org/XML/1998/namespace',
  xmlns: 'http://www.w3.org/2000/xmlns/',
  'xmlns:xlink': 'http://www.w3.org/2000/xmlns/',
}

/**
 * The namespace this attribute would have had if the browser had PARSED it on
 * this element, or `null` when the plain `setAttribute` spelling already agrees.
 *
 * The `charCodeAt(0) === 120` probe is a cheap reject for the ~100% of
 * attributes that cannot be in the table (`x` is the only first letter any
 * entry has), so the hot path costs one character compare and never touches the
 * record.
 */
export function foreignAttrNamespace(el: Element, key: string): string | null {
  if (key.charCodeAt(0) !== 120 /* 'x' */) return null
  const ns = el.namespaceURI
  if (ns === null || ns === XHTML_NS) return null

  return FOREIGN_ATTR_NS[key] ?? null
}

const SVG_NS_URI = 'http://www.w3.org/2000/svg'
const MATHML_NS_URI = 'http://www.w3.org/1998/Math/MathML'

/**
 * The attribute name the HTML parser would have given `key` on this element.
 *
 * `setAttribute` lowercases the name only on an HTML element. On an SVG or
 * MathML element it keeps the case, so `tabIndex` became a `tabIndex` attribute
 * that Chromium ignores (not focusable, not in the tab order — #4466), while the
 * same name in markup (SSR bytes, a compiled `_tpl` bake) parses to `tabindex`.
 * Lowercasing the names of core's `SVG_LOWERED_ATTR_RE` makes an ASSIGNED
 * attribute land exactly where a PARSED one does, for every HTML IDL name JSX
 * spells in camelCase (`tabIndex`, `autoFocus`, `crossOrigin`,
 * `referrerPolicy`, …), with `viewBox`/`preserveAspectRatio`/… untouched. A
 * camelCase name that SVG doesn't have (`colSpan`) stays as it is typed.
 *
 * It only picks the spelling: `guardUrl` and `isBlockedName` have judged the
 * name before, in any case.
 *
 * A name that differs in more than its case comes from core's `renamedAttr`, on
 * every element: `httpEquiv` is `http-equiv`, `ariaLabel` is `aria-label`.
 *
 * Cost: a lowercase name (every `data-*`/`aria-*` and nearly every attribute)
 * costs one `toLowerCase`, which V8 answers without allocating when nothing
 * changes, and never reads the DOM. Sinks that already know the element is HTML
 * (where `setAttribute` lowercases by itself) skip the call entirely (profiled
 * on the flow mount, #4485).
 */
export function foreignAttrName(el: Element, key: string): string {
  if (key.toLowerCase() === key) return key
  const renamed = renamedAttr(key)
  if (renamed !== null) return renamed
  const ns = el.namespaceURI
  if (ns === SVG_NS_URI) return SVG_LOWERED_ATTR_RE.test(key) ? lowerAttrName(key) : key
  if (ns === MATHML_NS_URI) return key === 'definitionURL' ? key : lowerAttrName(key)

  return key
}

/** `removeAttribute` under the name `foreignAttrName` writes. */
function removeAttr(el: Element, key: string): void {
  el.removeAttribute(foreignAttrName(el, key))
}

/**
 * `setAttribute`, upgraded to `setAttributeNS` for the foreign-content
 * qualified names the HTML parser namespaces. The ONE sink both
 * `setStaticProp` (h() path) and `applyAttrProp` (`_setAttr`, compiled path)
 * write string attribute values through, so the two cannot drift on it — the
 * same reason `_setAttr` exists at all.
 *
 * REMOVAL deliberately stays on the plain `removeAttribute(qualifiedName)`,
 * which the DOM specifies to match by qualified name and which was measured
 * removing an XLink-namespaced `xlink:href` correctly in Chromium. Adding a
 * namespaced removal path would be a second spelling with nothing to gain.
 *
 * An OBJECT is handed over as it is: `setAttribute` takes its text once, and a
 * page that enforces Trusted Types needs the trusted object itself.
 */
function setAttrNsAware(el: Element, rawKey: string, raw: unknown): void {
  const key = foreignAttrName(el, rawKey)
  const ns = foreignAttrNamespace(el, key)
  const value = (typeof raw === 'object' ? raw : String(raw)) as string
  if (ns === null) el.setAttribute(key, value)
  else el.setAttributeNS(ns, key, value)
}

/**
 * The nullish / boolean / text rules of an attribute, for `setStaticProp` (h()
 * path) and `applyAttrProp` (`_setAttr`, compiled path):
 *   - `null` / `undefined` remove it;
 *   - a boolean is core's `booleanAttr`, the rule the server and the compiler
 *     follow too: the word `true` or `false` on `aria-*`, `draggable`,
 *     `spellcheck` and the few others that take it, the attribute's presence on
 *     every other;
 *   - anything else is written as its text.
 */
export function writeAttr(el: Element, key: string, value: unknown): void {
  if (typeof value === 'boolean') value = booleanAttr(key, value)
  if (value == null) removeAttr(el, key)
  else setAttrNsAware(el, key, value)
}

/**
 * Apply a GENERIC attribute (not class/style/DOM-property) with the SAME
 * null / boolean normalization the `h()` path's
 * `setStaticProp` (below) performs. Exported as `_setAttr` for the
 * compiler's template fast path so a compiled DYNAMIC attribute binding
 * can't diverge from the runtime:
 *   - `null` / `undefined` → `removeAttribute` — NOT the literal
 *     `"undefined"` a raw `setAttribute(name, undefined)` would
 *     ToString-coerce. `aria-disabled={x ? 'true' : undefined}` (the
 *     recommended ARIA shape) must leave the attribute ABSENT on the
 *     nullish branch; `aria-*="undefined"` is an invalid ARIA value that
 *     assistive tech reads as the OPPOSITE state.
 *   - boolean on `aria-*`, `draggable`, `spellcheck`, … → the word
 *     `"true"`/`"false"` (core's `WORD_ATTR_RE`; their empty and missing states
 *     mean something else).
 *   - boolean on any other attr → presence/absence (HTML boolean attrs
 *     like `hidden`: `hidden={false}` must be ABSENT, not `hidden="false"`
 *     — which keeps the element hidden).
 *   - function → resolved first (callable-as-accessor, mirroring
 *     `applyProp` + SSR `renderProp`; live when called inside a `_bind`).
 *   - anything else → `setAttribute(name, String(value))`.
 *
 * The compiler routes class → `_setClass`, style → `_setStyle`, and the
 * DOM_PROPS set (`value`/`checked`/…) to a property assignment BEFORE a
 * value reaches this helper. Media `muted` needs both a live property write
 * and its existing attribute reflection here. This omits other DOM_PROPS AND
 * the `key in el` property routing: it shares only `writeAttr`, the nullish /
 * boolean / text rules, with `setStaticProp`, so the template and `h()` paths
 * cannot drift on this attribute class. Mirrors the `applyStyleProp`→`_setStyle` /
 * `applyClassProp`→`_setClass` extractions.
 */
// A media element's `muted` attribute controls defaultMuted, not its live audio
// state. Both the template attribute sink and h()/spreads must write the live
// property as well. Keep the existing attribute reflection for SSR parity.
function applyMediaMutedProp(el: Element, value: unknown): void {
  if (el.namespaceURI === XHTML_NS && (el.tagName === 'AUDIO' || el.tagName === 'VIDEO')) {
    ;(el as HTMLMediaElement).muted = value === '' || Boolean(value)
  }
}

export function applyAttrProp(el: Element, key: string, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'attr', key)
  // Refused NAMES first — BEFORE the accessor resolution below, which is
  // the load-bearing ordering. `_setAttr` is the compiled sink for every generic
  // dynamic attribute, and a lowercase handler name reaches it (the compiler's
  // own `on*` skip is `/^on[A-Z]/`, camelCase-only), so `onclick={expr}` wrote a
  // live handler on plain HTML — and a FUNCTION-valued one was CALLED here to
  // produce the string, executing user code during render exactly as the SSR
  // half of this bug did. Refusing above the call closes both.
  if (isBlockedName(el, key, value)) return
  if (typeof value === 'function') {
    // Callable-as-accessor, mirroring `applyProp`'s function branch and SSR's
    // `renderProp`. A BARE IDENTIFIER holding an accessor —
    // `aria-selected={active}` where `active = props.active` — reaches the
    // template path as a raw function the compiler can't prove callable, and a
    // raw `String(fn)` wrote the closure SOURCE into the attribute (also an
    // SSR<->client mismatch, since SSR resolves). Resolving here keeps the paths
    // agreeing; inside the compiler's usual `_bind(() => _setAttr(...))` wrapper
    // the call runs in a tracked frame, so signal reads stay live.
    value = (value as () => unknown)()
    // Dev: report the write again once an accessor value has been read, so the
    // reads it made are attributed to this element (#4446).
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'attr', key)
  }
  // A custom element takes the h() path's writer whole (`setStaticProp`), so
  // its property-or-attribute rule (`setCustomElementProp`, #5216), its URL
  // guard and its attribute writes are one implementation for both paths.
  if (el.localName.includes('-')) {
    setStaticProp(el, key, value)
    return
  }
  if (key === 'muted') applyMediaMutedProp(el, value)
  // URL guard — the SAME `guardUrl` `setStaticProp` runs as its FIRST branch,
  // so a compiled `<a href={u}>` refuses exactly what the h() and SSR paths
  // refuse. This helper is the sink for EVERY dynamic `href`/`src`/`action`/
  // `formaction`/`data`/`poster`/`cite`/`xlink:href` the template path emits —
  // including `_bindDirect`'s bare-signal updater `(v) => _setAttr(el, name, v)`.
  // Runs AFTER the accessor resolution above: what is written is the accessor's
  // result, so that is what is judged.
  value = guardUrl(el, key, value)
  if (!inputHook?.(el, key, value)) writeAttr(el, key, value)
}

/**
 * Marks an element whose `defaultValue` has already been established, so the
 * reflection below runs exactly ONCE per element. A Symbol rather than a string
 * expando so it can never collide with a user prop name (`key in el` walks
 * string keys), and an own property rather than a module-level Map so it dies
 * with the element — a registry keyed by DOM node is leak class C.
 */
export const DEFAULT_VALUE_INIT = Symbol('pyreon.defaultValueInit')

/**
 * `<select value>` whose option arrives after mount (#4820) — see
 * `select-wait.ts`. Installed only by `trackSelectOptions()`, which the compiler
 * emits for a module that makes a select with a value, so a plain `mount` carries
 * just this slot and its call.
 */
let selectWaitHook: ((sel: HTMLSelectElement, value: unknown) => void) | null = null

/** @internal Install the late-option handler (`select-wait.ts`). */
export function _setSelectWaitHook(hook: (sel: HTMLSelectElement, value: unknown) => void): void {
  selectWaitHook = hook
}

/**
 * Every write of a `value` and of an attribute, for `input-limits.ts`, which
 * gives `true` when it has written the attribute itself. Installed only by
 * `trackInputLimits()`, which the compiler emits for a module with an `<input>`
 * whose limits can change, so a plain `mount` carries just this slot and its
 * calls.
 */
let inputHook: ((el: Element, key: string, value: unknown) => boolean) | null = null

/** @internal Install the handler of changing limits (`input-limits.ts`). */
export function _setInputHook(hook: (el: Element, key: string, value: unknown) => boolean): void {
  inputHook = hook
}

/** Dev: the value (or the first `defaultValue`) the app wrote into an `<input>`, and what the field showed then. */
const writtenValues = /* @__PURE__ */ new WeakMap<Element, { text: string; shown: string }>()

let hasHintedInputLimits = false

/**
 * Dev, before an attribute is written: names `trackInputLimits()` for a range that
 * goes on showing the cut value when its limits allow more of the app's value.
 * The compiler cannot see a `type: 'range'` in a spread, which never becomes a
 * template, so `applyAttrProp` needs no hint.
 */
function hintInputLimits(el: Element, key: string): void {
  const field = el as HTMLInputElement
  const written = writtenValues.get(el)
  // Not for a field that the user changed.
  if (hasHintedInputLimits || !written || written.shown !== field.value || !/^(type|min|max|step)$/.test(key)) return
  queueMicrotask(() => {
    const { value } = field
    written.shown = value
    if (hasHintedInputLimits || writtenValues.get(el) !== written || field.type !== 'range') return
    const copy = field.cloneNode() as HTMLInputElement
    copy.value = written.text
    if (process.env.NODE_ENV !== 'production' && copy.value !== value) {
      hasHintedInputLimits = true
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] An <input type="range"> shows ${value} instead of ${copy.value}, because its limits changed after its value was written. Write type="range" on the element itself and not only in a spread. In an app that is not compiled or uses a compat package, call trackInputLimits() from '@pyreon/runtime-dom' once when the app starts.`,
      )
    }
  })
}

/**
 * Compiled sink for a DOM PROPERTY binding (`checked`, `selected`, `disabled`,
 * `multiple`, `readOnly`, `indeterminate`, and `value` on every element but
 * `<input>`/`<textarea>`, which go through `applyValueProp`). Exported as
 * `_setProp` and emitted INSIDE a reactive binding (`_bind`, `renderEffect`,
 * a selector subscription), so resolving a function here runs in that tracked
 * frame and the binding stays live.
 *
 * WHY a helper rather than the raw `el.checked = expr` the compiler used to
 * emit: the compiler cannot know whether a NAMED binding holds a value or an
 * accessor (`checked={isOn}` where `const isOn = () => on()`, a helper param,
 * a function-valued prop). The raw assignment stored the FUNCTION, which is
 * truthy, so the box was always checked (#4086). The h() path treats a
 * function prop as an accessor; this mirrors it.
 */
export function applyDomProp(el: Element, key: string, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', key)
  if (typeof value === 'function') {
    value = (value as () => unknown)()
    // Dev: report the write again once an accessor value has been read, so the
    // reads it made are attributed to this element (#4446).
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', key)
  }
  // The h() path's writer: `undefined` on `<progress>` is no value, `disabled=""`
  // is disabled, and `checked` sets the default that `form.reset()` returns to.
  setStaticProp(el, key, value)
}

/**
 * The STATIC-position twin of `applyDomProp` (`_setPropStatic`): emitted where
 * the compiler saw no signal read, so nothing wraps the call in a binding. A
 * function value there is still an accessor — the h() path wraps it in a
 * `renderEffect` and so does this, so `checked={isOn}` follows `on()` instead
 * of resolving once. The effect registers with the active EffectScope (the
 * component's), so it is disposed with the component like every other
 * template binding. Non-function values pay one `typeof`.
 */
export function applyDomPropStatic(el: Element, key: string, value: unknown): () => void {
  if (typeof value === 'function') {
    const read = value as () => unknown
    // Not relabelled: `applyDomProp` names the binding (`prop`). Its `loc`
    // therefore points here. Template-owned, see `applyAttrStatic`.
    return _renderBind(() => applyDomProp(el, key, read()))
  }
  applyDomProp(el, key, value)
  return _noopDispose
}

/**
 * The STATIC-position twins of `applyAttrProp` (`_setAttrStatic`),
 * `applyClassProp` (`_setClassStatic`) and `applyDangerousHtml`
 * (`_setHtmlStatic`), on the `applyDomPropStatic` pattern. The compiler emits
 * them where it saw no signal read and the value is not a literal, so nothing
 * wraps the call in a binding. The compiler cannot tell whether a NAMED value
 * holds an accessor (`title={label}` with `const label = () => …`, a helper
 * param, an import, a function-valued prop); the h() path treats any function
 * prop as one and wraps it in a `renderEffect`, and so do these, so the
 * attribute follows its signals instead of resolving once (#5182). The setter
 * itself resolves the function, so `applyAttrProp`'s event-handler refusal
 * still runs before any user code. Non-function values pay one `typeof`.
 *
 * The binding is TEMPLATE-owned (`_renderBind`): its disposer is RETURNED and
 * the compiler collects it into the template's cleanup, like a reactive
 * binding's. It must not register with the ambient EffectScope: a `_cond` arm
 * or a `_mountSlot` re-run builds its template outside any component scope, so
 * a scope-owned binding outlived every re-run on a detached node and kept
 * running after unmount. A non-function value returns `_noopDispose`.
 */
export function applyAttrStatic(el: Element, key: string, value: unknown): () => void {
  if (typeof value === 'function') return _renderBind(() => applyAttrProp(el, key, value))
  applyAttrProp(el, key, value)
  return _noopDispose
}

/** See `applyAttrStatic`. */
export function applyClassStatic(el: Element, value: unknown): () => void {
  if (typeof value === 'function') return _renderBind(() => applyClassProp(el, value))
  applyClassProp(el, value)
  return _noopDispose
}

/** See `applyAttrStatic`. */
export function applyDangerousHtmlStatic(el: Element, value: unknown): () => void {
  if (typeof value === 'function') return _renderBind(() => applyDangerousHtml(el, value))
  applyDangerousHtml(el, value)
  return _noopDispose
}

/**
 * Apply `value` to a form control, establishing `defaultValue` on the FIRST
 * application only. Exported as `_setValue` for the compiler's template fast
 * path so the compiled and `h()` paths cannot diverge on this attribute class
 * — the same extraction as `applyClassProp`→`_setClass`,
 * `applyStyleProp`→`_setStyle` and `applyAttrProp`→`_setAttr`.
 *
 * WHY the default has to be established at all: SSR serializes `value` as a
 * content ATTRIBUTE (it must — before JS arrives the box has to show text), and
 * that attribute IS the reset target, because `input.defaultValue` reflects it.
 * A client mount only ever set the PROPERTY, and a property assignment never
 * creates the attribute — so `form.reset()` CLEARED a field that a hydrated
 * page restored. Same form, same markup, different behaviour depending on
 * whether the user landed on the page or navigated to it. Reflecting the
 * default also makes the client's serialized DOM byte-match the server's, which
 * is what lets the SSR↔hydration parity fuzzer compare these shapes at all.
 *
 * WHY only the first application, rather than alongside every write: a
 * controlled input writes its signal from `onInput`, so the binding re-runs on
 * every keystroke. Moving `defaultValue` with it would drag the reset target
 * along with the typing and quietly turn `form.reset()` into a no-op. React
 * draws the line in exactly the same place — `initInput` seeds `defaultValue`
 * from the initial value, `updateInput` only ever follows an explicit
 * `defaultValue` prop.
 *
 * The default is scoped to `input`/`textarea`, the only elements with a
 * `defaultValue`. The default of a `select` lives in `<option selected>`:
 * `select-wait.ts` marks the option of the first value there, and waits for it
 * if it does not exist yet (#4820). Media `muted` is deliberately NOT normalized here — React, Preact and Solid all diverge
 * identically on both, so matching them is the industry-normal behaviour.
 */
export function applyValueProp(el: Element, value: unknown): void {
  if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', 'value')
  const node = el as HTMLInputElement
  // A function is an ACCESSOR, exactly as on the h() path (`applyProp`'s
  // function branch). A named binding — `value={getValue}`, a function-valued
  // prop — reaches the compiled sink as the function itself, and assigning it
  // wrote the closure SOURCE into the box. Inside the compiler's reactive
  // `_bind` wrapper this call is tracked, so the read stays live (#4086).
  if (typeof value === 'function') {
    value = (value as () => unknown)()
    // Dev: report the write again once an accessor value has been read, so the
    // reads it made are attributed to this element (#4446).
    if (process.env.NODE_ENV !== 'production') _rdNoteTarget(el, 'prop', 'value')
  }
  if (el.tagName === 'SELECT') {
    if (value != null) node.value = value as string
    selectWaitHook?.(el as HTMLSelectElement, value)
    return
  }
  // Nullish FIRST — the branch `setStaticProp` runs before it ever reaches this
  // helper, and the one the compiled path skipped: `HTMLInputElement.value` is
  // `[LegacyNullToEmptyString]`, which maps `null` → '' but NOT `undefined`, so
  // a compiled `<input value={maybe}>` showed the literal text "undefined"
  // while h() (removeAttribute) and SSR (no attribute) rendered an empty box.
  // Normalize both to the empty string and leave `defaultValue` alone: SSR
  // serializes nullish as NO attribute, so inventing `value=""` would be a
  // hydration mismatch, and a nullish FIRST application must not consume the
  // one-shot default establishment below (the real initial value may follow).
  if (value == null) {
    if (node.value !== '') node.value = ''
    inputHook?.(el, 'value', value)
    return
  }
  // The live property is authoritative and always assigned — that is the whole
  // reason `value` is a DOM_PROP rather than an attribute (a stale typed value
  // must be resettable by a signal write).
  const text = String(value)
  node.value = text
  if (process.env.NODE_ENV !== 'production') writtenValues.set(el, { text, shown: node.value })
  inputHook?.(el, 'value', text)

  const tag = el.tagName
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return

  const seen = el as unknown as Record<symbol, unknown>
  if (seen[DEFAULT_VALUE_INIT]) return
  seen[DEFAULT_VALUE_INIT] = true

  // The text itself, as the server writes it, not the property: that is what
  // the browser made of it with the attributes so far.
  node.defaultValue = text
}

function applyLiveBooleanProp(
  el: Element,
  key: 'checked' | 'defaultChecked' | 'indeterminate' | 'selected',
  value: unknown,
): void {
  const node = el as HTMLInputElement & HTMLOptionElement
  // These are live properties even for booleans and nullish values. A native
  // click can dirty checkedness and selectedness or clear mixed state without
  // changing attrs. `''` is the attribute's presence.
  const on = value === '' || Boolean(value)
  node[key] = on
  if (key === 'indeterminate') return

  // Like DEFAULT_VALUE_INIT, this marker is owned by the element and dies with
  // it. Explicit defaultChecked owns the reset target; later writes only update
  // live state. Every path establishes the marker on its first write. The default
  // is the value, not the property read back: a select with nothing chosen picks
  // its first option itself, and then that one answers `true`.
  const seen = el as unknown as Record<symbol, unknown>
  const isFirst = !(WRITTEN_CHECKED in seen)
  if (key === 'checked') {
    seen[WRITTEN_CHECKED] = node.checked
  } else if (isFirst) seen[WRITTEN_CHECKED] = undefined
  // The attribute, not `defaultSelected`: that property says the same in every
  // browser, and happy-dom does not have it.
  if (isFirst && key !== 'defaultChecked') node.toggleAttribute(key, on)
}

/**
 * The URL guard shared by `setStaticProp` (h() path) and `applyAttrProp`
 * (`_setAttr`, compiled path): core's `safeDomValue`, plus a dev warning. It
 * gives what may be written, converted once, and `null` for a refused URL. A
 * refused URL is then written like any `null`: the attribute is absent, on the
 * first write and on an update, as in the server's markup for the same state.
 */
function guardUrl(el: Element, key: string, value: unknown): unknown {
  const safe = safeDomValue(el, key, value)
  if (process.env.NODE_ENV !== 'production' && safe === null && value !== null) {
    console.warn(
      `[Pyreon] Blocked unsafe URL in "${key}" attribute: ${typeof value === 'string' ? value : `(${typeof value})`}`,
    )
  }

  return safe
}

/**
 * Refuse a prop by its NAME, whatever its value — the client twin of SSR's
 * `renderPropSkipped` skip: a property that replaces the element itself
 * (`isElementReplacingProp`), and an event-handler attribute.
 *
 * Writing a handler is not a cosmetic divergence, it is script execution: measured in
 * real Chromium, `setAttribute('onclick', 'window.x = 1')` on an HTML div AND on
 * an SVG `<rect>` both ran the string on the next click. Writing nothing
 * mirrors SSR's drop, so the paths agree on the absent attribute.
 *
 * WHICH names are handlers is a rule about the form of the name, the same one
 * on the server and in compiled templates (`isEventHandlerAttr`). The element is
 * only asked for a custom element's own property (`isElementEventHandlerAttr`).
 */
function isBlockedName(el: Element, key: string, value: unknown): boolean {
  const refused = isRefusedName(el, key)
  if (process.env.NODE_ENV !== 'production' && refused) {
    console.warn(
      isElementReplacingProp(key)
        ? `[Pyreon] Refused to write "${key}": it replaces the element itself, not its content. ` +
            `Use the sanitized \`innerHTML\` prop, \`dangerouslySetInnerHTML\`, or \`textContent\`.`
        : `[Pyreon] Refused to write event-handler attribute "${key}" (${typeof value}). ` +
            `An inline handler attribute is executable markup. Use the camelCase prop ` +
            `(onClick={fn}) — it binds a real listener instead of serializing a string. ` +
            `A name of the form "on" + letters is read as a handler: if "${key}" is data, use a data-* name` +
            (el.localName.includes('-') ? `, or define <${el.localName}> with a property "${key}" before it is written.` : '.'),
    )
  }

  return refused
}

// INVARIANT (every `_setX` the compiler emits): `applyAttrProp` (`_setAttr`),
// `applyValueProp` (`_setValue`), `applyStyleProp` (`_setStyle`),
// `applyClassProp` (`_setClass`) and `applyDangerousHtml` (`_setHtml`) are each
// entered by the compiled template path AFTER the compiler has ROUTED the
// attribute by name — so each helper must carry every branch of
// `setStaticProp` that sits ABOVE that helper's own dispatch point (the url
// guard, the nullish branch, …), or the compiled path silently writes what
// the h() path refuses. `setx-superset-differential.test.tsx` locks the three
// paths (compiled / h() / SSR) against each other.
function setStaticProp(el: Element, key: string, value: unknown): void {
  // The URL guard, at the TOP rather than beside each branch that writes. `safe`
  // is what every write below the custom-element branch uses. Refused NAMES do
  // not get here: both callers, `applyProp` and `applyAttrProp`, ask
  // `isBlockedName` before they resolve a function value.
  const safe = guardUrl(el, key, value)

  if (key === 'muted') applyMediaMutedProp(el, value)

  if (key === 'class' || key === 'className') {
    applyClassProp(el, value)
    return
  }

  if (key === 'style') {
    applyStyleProp(el as HTMLElement, value)
    return
  }

  // A custom element's PROPERTY gets the value itself (a number, an array, an
  // object), not our string, or `null` when its text is refused. An object is
  // judged by the text it has now; what the element later makes of it is up to
  // the element.
  if (setCustomElementProp(el, key, safe === null ? safe : value)) return
  value = safe

  // Checkedness, selectedness and mixed state must bypass boolean-presence and
  // nullish attribute handling. Keep their namespace check and live-property
  // assignment together, including the checked/defaultChecked reset contract.
  if (
    (key === 'selected' && el.tagName === 'OPTION') ||
    ((key === 'checked' || key === 'defaultChecked' || key === 'indeterminate') &&
      el.tagName === 'INPUT' &&
      el.namespaceURI === XHTML_NS)
  ) {
    applyLiveBooleanProp(el, key, value)
    return
  }

  // `value` on a form control is a live PROPERTY: clearing it means
  // `node.value = ''`. `removeAttribute` would leave whatever the user typed in
  // the field and wipe `defaultValue` (the attribute IS the reset default). The
  // first write also sets that default, so `form.reset()` behaves the same on a
  // client-mounted page as on a hydrated one. A `<select>` reaches here from a
  // spread or `applyProps`, and its value may need to wait for its option
  // (`select-wait.ts`). See `applyValueProp`.
  if (key === 'value' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
    applyValueProp(el, value)
    return
  }

  if (process.env.NODE_ENV !== 'production') hintInputLimits(el, key)
  if (inputHook?.(el, key, value)) return

  if (value == null || typeof value === 'boolean') {
    writeAttr(el, key, value)
    return
  }

  // SVG and MathML elements: ALWAYS setAttribute. Many of their properties are
  // read-only `SVGAnimated*` getters (`SVGRectElement.x`, `SVGMarkerElement.refX`),
  // so `el[key] = value` throws "has only a getter". React/Vue/Solid skip the
  // property-assignment optimization for non-HTML elements for the same reason.
  if (el.namespaceURI && el.namespaceURI !== XHTML_NS) {
    // `textContent` is a Node PROPERTY with no content attribute; on an HTML
    // element it takes the `key in el` route below. Writing it as an attribute
    // here left `<text textContent="…">` empty.
    if (key === 'textContent') {
      el.textContent = String(value)
      return
    }
    // `setAttrNsAware`, not a bare `setAttribute`: this is the branch every
    // SVG/MathML attribute lands in, and it is where a QUALIFIED name
    // (`xlink:href`) needs the namespace the HTML parser would have given it.
    // Without it the h() path wrote a null-namespace attribute an SVG `<use>`
    // ignores — so the sprite idiom was broken on this path too, which is why
    // bailing the compiled path here was not a fix.
    setAttrNsAware(el, key, value)
    return
  }

  // `data-*` / `aria-*` are ATTRIBUTE semantics, always — including on custom
  // elements. The hyphenated-tag property branch below exists so a custom
  // element's CONSTRUCTOR picks up rich values set pre-upgrade, but routing
  // `data-name` through it sets a JS PROPERTY that `getAttribute` / `dataset` /
  // CSS selectors / SSR HTML all disagree with. Real hit: the server-island
  // marker carried its name in SSR HTML but lost it on every client mount.
  // Matches React/Vue/Solid.
  if (key.startsWith('data-') || key.startsWith('aria-')) {
    // HTML element (the foreign branch returned above): `setAttribute`
    // lowercases the name itself and no qualified name applies, so the plain
    // call is exactly what `setAttrNsAware` would do here, minus its checks.
    el.setAttribute(key, String(value))
    return
  }

  // A custom element was assigned already (`setCustomElementProp`); assigning
  // again would run a throwing setter twice. The parts of a link's URL
  // (`protocol`, `host`, `hash`, …) are properties of `<a>` and `<area>` that
  // rewrite `href`, and no attributes: they are written as the server writes
  // them. No other element has a property `URL` has, except `href`, which is
  // the same as its attribute.
  if (key in el && !(key in URL.prototype) && !el.localName.includes('-') && !(typeof value === 'string' && losesText(el, key))) {
    // `key in el` answers "does this property EXIST?", but the assignment below
    // needs the stronger "is it WRITABLE?" — and `in` is true for a getter-only
    // IDL accessor (`input.list` / `input.form` / `select.options` /
    // `table.rows` / `video.buffered` / `input.labels` / `input.validity`).
    // Framework code is ESM, hence STRICT MODE, so assigning to one THROWS
    // rather than silently no-opping, taking the whole mount down. `list` is an
    // advertised JSX prop, so `<input list="dl">` — ordinary documented API —
    // crashed with "Cannot set property list ... which has only a getter".
    //
    // The catch falls back to the attribute, which is the CORRECT destination
    // for the reachable cases rather than mere crash-avoidance: `list` and
    // `form` ARE content attributes whose IDL properties are read-only precisely
    // because they return the RESOLVED element. Matches React and Preact, both
    // of which set the attribute here; Preact's shipped `dist/preact.js` uses
    // this exact shape (`l in n) try{n[l]=…}catch(n){}` falling through to
    // `setAttribute`).
    //
    // try/catch rather than a descriptor/writability probe because the probe is
    // not affordable on this hot path: measured in Chromium over 200k
    // assignments, try/catch costs 0.96-1.01x of a bare assign (V8's
    // zero-cost-on-success exceptions), while a prototype-chain
    // `getOwnPropertyDescriptor` walk costs 1.70-3.23x and even a
    // WeakMap-cached walk costs 1.18-1.36x AND would add a module-level cache.
    // A hardcoded name list was rejected outright: it silently rots the moment
    // the DOM grows another read-only accessor (the "gate input list is a
    // silent-hole generator" class).
    //
    // Accepted trade-off: this also swallows a genuine SETTER exception (e.g.
    // `input.valueAsNumber = 5` on a text input throws DOMException) and writes
    // an attribute instead. That is strictly better than the status quo, which
    // was to take down the entire mount, and it leaves the value visible in the
    // DOM. Deliberately silent — no dev warning — because for `list`/`form` the
    // fallback is the right answer, so warning would cry wolf on correct code.
    try {
      ;(el as unknown as Record<string, unknown>)[key] = value
      // A `value` counts more, whichever is written first.
      if (process.env.NODE_ENV !== 'production' && key === 'defaultValue' && !writtenValues.has(el)) {
        writtenValues.set(el, { text: String(value), shown: (el as HTMLInputElement).value })
      }

      return
    } catch {
      el.setAttribute(key, String(value))
      return
    }
  }

  el.setAttribute(foreignAttrName(el, key), String(value))
}

/**
 * Would the DOM property `key` turn a text into something else? `draggable`,
 * `translate` and `disabled` are booleans there ("no" counts as true, "" as
 * false), `width` and `rows` are numbers ("100%" counts as 0). `hidden` changes
 * its type with its value, and `nonce` leaves its attribute out. Such a text is
 * written as the attribute, as templates and the server write it.
 */
function losesText(el: Element, key: string): boolean {
  if (key === 'hidden' || key === 'nonce') return true
  if (PROPERTY_ONLY_PROPS.has(key)) return false
  const type = typeof (el as unknown as Record<string, unknown>)[key]

  return type === 'boolean' || type === 'number'
}

/**
 * Where a prop goes on a CUSTOM element (an XHTML element with a hyphenated
 * tag), for the h() path (`setStaticProp`) and the compiled path
 * (`applyAttrProp`) alike (#5216). An object or function (`Object(value) ===
 * value`) is a property, which an attribute would stringify. A primitive is a
 * property only when the element has a REAL one, on its prototype chain;
 * otherwise it goes to the caller's attribute writes (set, or removed for
 * null/undefined/false), so an element that reads `observedAttributes` sees
 * it, after deleting any own property an earlier object write left (which
 * would otherwise capture every later write). A hyphenated name (`data-*`,
 * `aria-*`, `camera-orbit`) is always an attribute, and so is a lowercase
 * global whose property is spelled differently (`tabindex` / `tabIndex`).
 * A text, a boolean or a nullish value for a global attribute (`title`,
 * `hidden`, `translate`) that the class leaves alone is written as on every
 * other element (`isGlobalAttr`).
 * Decided at EACH write, so an element defined after mount gets properties
 * from its next update on. Returns whether it wrote.
 *
 * A property is REAL when the element has it: on its prototype chain, or as an
 * own property its class made (a class field, an accessor defined in the
 * constructor). Real properties are only ever assigned. The one property this
 * may delete is an own property the runtime CREATED, by writing an object to a
 * name the element did not have. `_ceExpandos` records the value written and
 * the element's prototype at that moment. The property is deleted only when
 * BOTH hold: the prototype is unchanged or the new one has the key, AND the
 * own property is still a CONFIGURABLE data property holding exactly the
 * value written (a frozen or sealed element, or a property redefined
 * non-configurable, cannot lose it: deleting would throw).
 * Anything else (a value assigned by hand, an accessor defined on the element,
 * a class field) is the element's own: the entry is forgotten and the value
 * assigned. A primitive that deletes ours goes to the attribute. An upgrade
 * always swaps the prototype: if the new one has the key, the next write deletes ours and goes
 * through the class's accessor; if not, the class may have kept or redefined
 * the property (a class field, `count = this.count ?? 0`, the Lit upgrade
 * pattern), so it is real from then on and is assigned. Accepted consequence:
 * an ATTRIBUTE-only element defined late that received an object before its
 * definition keeps that name as a property afterwards (later primitives are
 * assigned; the attribute is not written).
 */
function setCustomElementProp(el: Element, key: string, value: unknown): boolean {
  if (!isCustomElement(el) || key.includes('-')) return false
  const record = el as unknown as Record<string, unknown>
  const owned = _ceExpandos.get(el)
  const mine = owned?.get(key)
  if (mine) {
    owned?.delete(key)
    const proto: object = Object.getPrototypeOf(el)
    const own = Object.getOwnPropertyDescriptor(el, key)
    if ((mine[1] === proto || key in proto) && own?.configurable && own.value === mine[0]) {
      // Still ours. A class accessor now on the prototype, or a primitive (the
      // attribute): delete it. Another object with the prototype unchanged:
      // keep it and assign in place, since an element made non-extensible since
      // could not take it back.
      if (key in proto || Object(value) !== value) delete record[key]
      else owned?.set(key, [value, proto])
    }
  }
  if (key in el) {
    // Not the element's own: the writes of every other element follow.
    if (isGlobalAttr(el, key, value)) return false
    try {
      record[key] = value
      return true
    } catch {
      // Not writable (a getter-only accessor, a frozen element) or the setter
      // threw: the caller's attribute writes, which do not assign again. A name
      // of an event handler (`onsale`) is no attribute, so nothing is written.
      return isEventHandlerAttr(key)
    }
  }
  // A primitive, or an element that cannot take a new property (frozen, sealed,
  // `preventExtensions`): the attribute, and nothing is recorded.
  if (Object(value) !== value || !Object.isExtensible(el)) return false
  record[key] = value
  _ceExpandos.set(el, (owned ?? new Map<string, CeExpando>()).set(key, [value, Object.getPrototypeOf(el)]))

  return true
}

const isCustomElement = (el: Element) => el.localName.includes('-') && el.namespaceURI === XHTML_NS

/**
 * Is `key` a property that every HTML element has for an attribute (`title`,
 * `hidden`, `translate`), and that the custom element's class did not make its
 * own? As a property it would read "no" as true and write `undefined` as text.
 * Only for a value that an attribute can say: a text, a boolean or none.
 */
function isGlobalAttr(el: Element, key: string, value: unknown): boolean {
  if (value != null && typeof value !== 'boolean' && typeof value !== 'string') return false
  if (!(key in HTMLElement.prototype) || PROPERTY_ONLY_PROPS.has(key)) return false
  for (let owner: object | null = el; owner && owner !== HTMLElement.prototype; owner = Object.getPrototypeOf(owner)) {
    if (Object.hasOwn(owner, key)) return false
  }

  return true
}

// The own properties `setCustomElementProp` created on each custom element, with
// the value written and the element's prototype then: the only properties it
// may delete. Filled only on that rare path (an object written to a name the element does not have). Keyed by the element, so an
// entry is evicted when its element is garbage-collected (memory-leak class C:
// no module-level growth past live elements); the write sequence tests in
// custom-element-compiled-props.test.tsx exercise the add and delete paths.
/** The value written, and the element's prototype at that moment. */
type CeExpando = [value: unknown, proto: object]

const _ceExpandos: WeakMap<Element, Map<string, CeExpando>> = new WeakMap()
