/**
 * styled() component factory. Creates Pyreon components that inject CSS
 * class names from tagged template literals.
 *
 * Supports:
 * - styled('div')`...` and styled(Component)`...`
 * - styled.div`...` (via Proxy)
 * - `as` prop for polymorphic rendering
 * - $-prefixed transient props (not forwarded to DOM)
 * - Custom shouldForwardProp for per-component prop filtering
 * - Static path optimization (templates with no dynamic interpolations)
 * - Boost specificity via doubled selector
 *
 * CSS nesting (`&` selectors) works natively — the resolver passes CSS
 * through without transformation, so `&:hover`, `&::before`, etc. work
 * as-is in browsers supporting CSS Nesting (all modern browsers).
 */
import type { ComponentFn, Ref, VNode } from '@pyreon/core'
import { cx, h } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import { computed, isServer, renderEffect, runUntracked, signal } from '@pyreon/reactivity'
import { _rdLabelSubscribers, _rdNoteTarget } from '@pyreon/reactivity/internal'
import { cpseEnabled, cpseRewrite } from './cpse-state'
import { buildProps, forwards, isTransient } from './forward'
import { type Interpolation, normalizeCSS, resolve } from './resolve'
import { isDynamic, nextDefinition } from './shared'
import { onSheetClear, sheet, type StyledLevel } from './sheet'
import { useThemeAccessor } from './theme-context'

// Dev-time counter sink — see packages/internals/perf-harness/COUNTERS.md.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// `innerRef` → `ref` alias. `@pyreon/elements` Element treats `innerRef` as a
// first-class prop (it's a multi-layer component where a plain `ref` might land
// on a wrapper, not the inner DOM node). A `styled()` component renders a SINGLE
// DOM node, so plain `ref` already targets it — but users coming from Element
// reasonably reach for `innerRef`, and a bare styled() would otherwise SILENTLY
// drop it (it's not a forwarded DOM prop), so the ref callback never fires.
// Accepting it as a `ref` alias makes the convention uniform across Element +
// styled and turns a silent-no-op footgun into working code. An explicit `ref`
// always wins. Returns `rawProps` UNCHANGED (zero alloc) when there's nothing to
// alias — the dominant path. `getOwnPropertyDescriptors` preserves getter-shaped
// reactive props + symbol-keyed brands; the new object drops `innerRef` so it
// never reaches the DOM as an invalid `innerref=` attribute.
function aliasInnerRef(rawProps: Record<string, any>): Record<string, any> {
  if (rawProps.innerRef == null || rawProps.ref != null) return rawProps
  const descs: Record<string, PropertyDescriptor> = Object.getOwnPropertyDescriptors(rawProps)
  // Guarded above (rawProps.innerRef != null) ⇒ the own descriptor exists.
  descs.ref = descs.innerRef!
  delete descs.innerRef

  return Object.defineProperties({}, descs)
}

// ── Custom-Property Style Extraction (CPSE) — opt-in default-pipeline hook ──
// `@pyreon/ui-core`'s `init({ styleExtraction: true })` calls `setStyleExtraction`
// to enable + inject `cpseRewrite` (it lives in `@pyreon/unistyle`, which styler
// cannot import — dep direction). EVERY branch below is gated on `cpseEnabled`,
// so with the flag off (the default) this is byte-identical to the classic path.
// Scope: the NON-reactive (static + SSR) resolve — plain `styled` + `Element`
// ($element path). The reactive (rocketstyle accessor) path stays classic.
// Win: O(1) CSS rules (the value lives in an inline custom property); the styler
// still resolves per distinct $element, so resolve stays O(N) (documented).
// The flag and the rewrite live in `./cpse-state` so the `./internal` entry
// (which exports `setStyleExtraction`) shares only that module with the main
// entry, not the whole styled engine.
// Theme key for the per-definition `$element` cache when no theme object is
// provided (WeakMap keys must be objects).
const NO_THEME = {}

/**
 * One cached class of a dynamic styled component, with the props its styles
 * read besides the two objects that key the cache (`$rocketstyle` /
 * `$rocketstate` on the rocketstyle path; the theme and the `$element` /
 * `$text` bundle on the elements path). A style callback may read any prop:
 * the documented `cursor: pointer` gate reads `onClick` / `href`. Keyed on the
 * two objects alone, every instance with the same key got the class of the
 * first one resolved (#4434). An entry is reused only when each recorded prop
 * still has the same value: primitives by value, objects by identity (through
 * a `WeakRef`, so the cache never keeps a prop object alive), functions by
 * presence (a handler's identity changes per instance), and an absent prop as
 * absent (so `'x' in props` is keyed too).
 */
interface ClassEntry {
  readonly cls: string
  readonly keys: readonly PropertyKey[]
  readonly vals: readonly unknown[]
  /** CPSE per-instance vars of this resolve (elements path, flag on), restored on a hit. */
  readonly cpse: Record<string, string> | null
}

// Sentinels. Plain object literals, not `Symbol()`: bundlers keep a module-level
// call in every bundle that imports the barrel (it cost `useTheme` alone 25 B).
const FN = {}
const ABSENT = {}
// Variants kept per key pair (one per distinct set of read prop values); the
// oldest is dropped first. Pairs themselves die with their key objects.
const MAX_CLASS_VARIANTS = 16
type ClassCache = WeakMap<object, WeakMap<object, ClassEntry[]>>

const propToken = (v: unknown): unknown =>
  typeof v === 'function' ? FN : v !== null && typeof v === 'object' ? new WeakRef(v) : v

const tokenMatches = (token: unknown, v: unknown): boolean =>
  token === FN
    ? typeof v === 'function'
    : token instanceof WeakRef
      ? token.deref() === v
      : Object.is(token, v)

/** The variant list for one key pair, created on first use. */
const variantsFor = (cache: ClassCache, a: object, b: object): ClassEntry[] => {
  let inner = cache.get(a)
  if (!inner) {
    inner = new WeakMap()
    cache.set(a, inner)
  }
  let variants = inner.get(b)
  if (!variants) {
    variants = []
    inner.set(b, variants)
  }

  return variants
}

/** What a component of `styled()` renders. */
interface Chain {
  /** The innermost tag: an element, or a component that `styled()` did not make. */
  readonly tag: Tag
  /** The CSS of every level that has some for these props, innermost first. */
  readonly css: (props: Record<string, any>) => StyledLevel[]
  readonly isDynamic: boolean
  /** Which props reach the element, for its tag. */
  readonly filter: ((prop: string, tag: string) => boolean) | undefined
}

/**
 * The chain of each component that `styled()` made. `styled(Base)` does not wrap
 * `Base`: it renders the tag of `Base` itself, with the class of `Base` and one of
 * its own. So the sheet knows both levels and writes the rule of the outer one
 * later (`sheet.insertLevels`), also when the CSS of `Base` depends on props and
 * is written when it is first rendered.
 */
const chains = new WeakMap<object, Chain>()

/** The chain of a new component: that of `tag`, if `styled()` made it, and one more level. */
const chainOf = (
  tag: Tag,
  strings: TemplateStringsArray,
  values: Interpolation[],
  { layer, shouldForwardProp: own }: StyledOptions = {},
): Chain => {
  const base = chains.get(tag as ComponentFn)
  const isAnyDynamic = values.some(isDynamic) || !!base?.isDynamic
  const order = isAnyDynamic ? undefined : nextDefinition()

  return {
    tag: base ? base.tag : tag,
    css(props) {
      const levels = base ? base.css(props) : []
      // Inline resolve for the common no-values case
      const text = normalizeCSS(values.length === 0 ? (strings[0] as string) : resolve(strings, values, props))
      if (text) levels.push([text, layer, order])

      return levels
    },
    isDynamic: isAnyDynamic,
    // The filter of `Base` was written for its element, so a prop has to pass both.
    // It need not know the `$` props of the outer one, and those never pass.
    filter:
      base && (own || base.filter)
        ? (prop, element) => !isTransient(prop) && (base.filter ?? forwards)(prop, element) && (!own || own(prop))
        : own && ((prop) => own(prop)),
  }
}

/**
 * Resolve through a Proxy that records the props the styles read or test
 * (`get`, `in`, `getOwnPropertyDescriptor`). `reads` is null when the styles
 * enumerated the props (a rest spread, `Object.keys`) and so may depend on any
 * of them; such a class is not cached.
 */
const resolveRecordingReads = (
  css: Chain['css'],
  props: Record<string, any>,
): { levels: StyledLevel[]; reads: PropertyKey[] | null } => {
  const read = new Set<PropertyKey>()
  let enumerated = false
  const note = (key: PropertyKey): void => {
    read.add(key)
  }
  const levels = css(
    new Proxy(props, {
      get(target, key) {
        note(key)

        return target[key as keyof typeof target]
      },
      has(target, key) {
        note(key)

        return key in target
      },
      getOwnPropertyDescriptor(target, key) {
        note(key)

        return Reflect.getOwnPropertyDescriptor(target, key)
      },
      ownKeys(target) {
        enumerated = true

        return Reflect.ownKeys(target)
      },
    }),
  )

  return { levels, reads: enumerated ? null : [...read] }
}

/** Merge CPSE custom-property vars into a finalProps `style` (object | string | absent). */
const mergeCpseStyle = (finalProps: Record<string, any>, vars: Record<string, string>): void => {
  const existing = finalProps.style
  if (existing == null) {
    finalProps.style = vars
  } else if (typeof existing === 'string') {
    let s = existing.trim()
    if (s && !s.endsWith(';')) s += ';'
    for (const k in vars) s += `${k}:${vars[k]};`
    finalProps.style = s
  } else if (typeof existing === 'object') {
    finalProps.style = { ...existing, ...vars }
  }
}

/** The class of the outermost level (`sheet.insertLevels`). It is made from those below it, so it stands for all of them. */
const outermost = (classes: string): string => classes.slice(classes.lastIndexOf(' ') + 1)

/**
 * Put the new generated classes, one for each level, where the old ones were. The
 * first render and the server write them behind the class of the component inside
 * and in front of the user's class; that order stays, and so do the classes other
 * code has added to the element. A class binding that was faster has written the
 * new ones already.
 *
 * `owned`: the element is known to be the one with the class. Returns whether
 * the element had the old classes or has the new ones. If not, there is no element
 * yet, or the component gave its `ref` to another element than its class.
 */
const swapClass = (el: Element | null, prev: string, next: string, owned: boolean): boolean => {
  if (!el) return false
  const { classList } = el
  const had = classList.contains(outermost(prev))
  const has = classList.contains(outermost(next))
  if (had || (owned && !has)) {
    const generated = `${prev} ${next}`.split(' ')
    const names = [...classList]
    const kept = names.filter((name) => !generated.includes(name))
    // Every name before the first old one is kept, so it has the same place in both lists.
    kept.splice(Math.max(names.findIndex((name) => generated.includes(name)), 0), 0, next)
    el.setAttribute('class', cx(kept))
  }

  return had || has
}

type Tag = string | ComponentFn<any>

/**
 * Do `class` and `ref` reach the same tag, with nothing added to the class? A
 * tag, a component that says so with a `passesClass` static (Element, Text, List),
 * and a styled one of those. Any other component may add a live class of its own,
 * or use the `ref` for something else, also when it is the `tag` prop (`inner`)
 * of an Element.
 */
const passesClass = (tag: Tag, inner?: unknown): boolean =>
  typeof tag === 'string' || (!!(tag as { passesClass?: boolean }).passesClass && typeof inner !== 'function')

/** The tag of a DOM element, `false` for a component. */
const domTag = (tag: Tag): string | false => typeof tag === 'string' && tag

export interface StyledOptions {
  /** Custom prop filter. Return true to forward the prop to the DOM element. */
  shouldForwardProp?: (prop: string) => boolean
  /**
   * CSS @layer name. Rules are wrapped in `@layer <name> { ... }`.
   * Framework CSS uses three layers with explicit ordering (`LAYER_ORDER`):
   *   `@layer elements, rocketstyle, instance;`
   * Elements (base layout) use `'elements'`, rocketstyle themes use
   * `'rocketstyle'`, and an Element's per-instance `css` prop lands in
   * `'instance'` (a nested `@layer instance { … }` block, hoisted by the
   * sheet). The ordering makes each layer override the ones before it
   * regardless of source order.
   */
  layer?: string
}

const getDisplayName = (tag: Tag): string =>
  typeof tag === 'string'
    ? tag
    : (tag as ComponentFn<any> & { displayName?: string }).displayName || tag.name || 'Component'

// SSR detection — evaluated once at module load (matches `sheet.ts` /
// `@pyreon/runtime-server`). On the server every render is a single pass with
// no client reactivity, so `DynamicStyled` skips the computed subscription +
// ref closure + renderEffect (all client-only dead weight server-side).
// `isServer` (from @pyreon/reactivity) is the same `typeof document` check,
// now the canonical framework primitive instead of a local copy.
const IS_SERVER = isServer

// Component cache: same template literal + tag + no options → same component.
// WeakMap on `strings` (TemplateStringsArray is object-identity per source location).
// `let` so `sheet.clearAll()` (HMR / dev reload) can drop stale entries by
// swapping the WeakMap reference — WeakMap has no `.clear()` method, and stale
// `StaticStyled` ComponentFns left behind would keep returning class names the
// sheet just deleted from the DOM.
let staticComponentCache = new WeakMap<TemplateStringsArray, Map<Tag, ComponentFn>>()

// Single-entry hot cache — 3 reference comparisons, no Map/WeakMap overhead.
// All 3 fields move atomically (consolidated into one object so `clearAll`
// resets them together — pre-fix, partial state was possible if a reset
// path forgot one field).
const _hotCache: {
  strings: TemplateStringsArray | null
  tag: Tag | null
  component: ComponentFn | null
} = { strings: null, tag: null, component: null }

// Subscribe to `sheet.clearAll()` (HMR / dev-time reset). Drops both the
// WeakMap and the hot-cache slots so subsequent `styled()` calls produce
// fresh components with up-to-date class names. Static class names emitted
// before `clearAll` are stale by the time the user observes them — the rule
// they pointed at has been deleted from the DOM.
// Registered lazily on the first `styled()` call (one-shot) rather than at
// module top level: a top-level `onSheetClear(...)` call is an unremovable
// side effect that retains styled's whole component machinery in every
// consumer bundle, styling used or not. Timing-safe: before the first
// `styled()` call both caches are empty, so a `clearAll()` in that window has
// nothing to invalidate.
let _clearHookRegistered = false

const registerClearHook = (): void => {
  if (_clearHookRegistered) return
  _clearHookRegistered = true
  onSheetClear(() => {
    staticComponentCache = new WeakMap()
    _hotCache.strings = null
    _hotCache.tag = null
    _hotCache.component = null
  })
}

const createStyledComponent = (
  tag: Tag,
  strings: TemplateStringsArray,
  values: Interpolation[],
  options?: StyledOptions,
): ComponentFn => {
  registerClearHook()
  // Ultra-fast hot cache: 3 reference comparisons → return immediately
  if (values.length === 0 && !options) {
    if (strings === _hotCache.strings && tag === _hotCache.tag)
      return _hotCache.component as ComponentFn

    // WeakMap fallback for alternating patterns
    const tagMap = staticComponentCache.get(strings)
    if (tagMap) {
      const cached = tagMap.get(tag)
      if (cached) {
        _hotCache.strings = strings
        _hotCache.tag = tag
        _hotCache.component = cached

        return cached
      }
    }
  }

  const chain = chainOf(tag, strings, values, options)
  const { tag: rootTag, css, filter } = chain

  const register = (component: ComponentFn): ComponentFn => {
    // A prop filter may keep the `ref` back.
    Object.assign(component, { displayName: `styled(${getDisplayName(tag)})`, passesClass: !filter && passesClass(rootTag) })
    chains.set(component, chain)

    return component
  }

  // STATIC FAST PATH: no function interpolations → compute class once at creation time
  if (!chain.isDynamic) {
    const levels = css({})

    // `use = false`: creation is not a render. On the server the class reaches
    // a request's `<style>` only when a render marks it used (StaticStyled
    // below) — otherwise whichever request first evaluated this module would
    // carry the rules of every component the module DEFINES.
    const staticClassName = sheet.insertLevels(levels, false)
    const serverClasses = IS_SERVER && staticClassName ? staticClassName.split(' ') : []

    // Pre-built VNode for the no-extra-props hot path (`<MyStyled />`). Same
    // shape `h(rootTag, { class })` would produce per render, but allocated once
    // at component-creation time. Mount.ts spreads `vnode.props` into a new
    // object before invoking the component (mount.ts:404-418 doesn't mutate
    // the source vnode), so sharing the same VNode across mount sites is
    // safe. `vnode.children` is empty here because the empty-rawProps branch
    // also implies no children were passed — `rawProps.children` would be
    // `undefined` and the `Array.isArray ? : ?? : []` chain produces `[]`.
    //
    // **Cache lifetime**: this VNode references `staticClassName`, which
    // is the className the sheet just inserted. The `onSheetClear`
    // subscriber wired at module top (see ~line 80) drops the outer
    // `staticComponentCache` + `_hotCache` on `sheet.clearAll()` (HMR /
    // dev reload). That forces a fresh `createStyledComponent` call on
    // the next mount, which produces a fresh `cachedEmptyVNode` with
    // the new (sheet-inserted) className. Cache lifetime is correctly
    // tied to the sheet's lifetime — no separate VNode-cache
    // invalidation needed.
    const cachedEmptyVNode = h(_appComponent(rootTag) as string, staticClassName ? { class: staticClassName } : {})

    const StaticStyled: ComponentFn = (rawPropsIn: Record<string, any>): VNode | null => {
      // The class was inserted once, at creation. If the sheet has since
      // dropped it (eviction, `reset()`, HMR `clearAll()`), put it back: the
      // content hash is deterministic, so the className — and the pre-built
      // VNode carrying it — stay valid. A constant-true check until the
      // sheet's first removal.
      if (!sheet.isLive(staticClassName)) sheet.insertLevels(levels)
      // SSR: a render never calls `insert()` — tell the sheet this request
      // used the classes, each at the place of its definition (see `markUsed`).
      for (let i = 0; i < serverClasses.length; i++) sheet.markUsed(serverClasses[i]!, levels[i]![2])
      // Normalize `innerRef` → `ref` before the ref-aware fast path below
      // (otherwise an innerRef-only call would hit the cached ref-less VNode).
      const rawProps = aliasInnerRef(rawPropsIn)
      // Hot path: no extra props beyond what's empty AND no `ref` / `as`.
      // `for ... in` over an empty object is O(0); the `break` exits on the
      // first key. Skipping the cache when `ref` is present is necessary
      // because the user expects their callback to fire on the mounted DOM
      // node — the pre-built VNode has no `ref` in its props.
      let hasExtraProps = false
      for (const _k in rawProps) {
        hasExtraProps = true
        break
      }
      if (!hasExtraProps && rawProps.ref == null) {
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('styler.staticVNode.hit')

        return cachedEmptyVNode
      }

      const finalTag = rawProps.as || rootTag
      const finalProps = buildProps(rawProps, staticClassName, domTag(finalTag), filter)

      return h(
        _appComponent(finalTag) as string,
        finalProps,
        ...(Array.isArray(rawProps.children)
          ? rawProps.children
          : rawProps.children != null
            ? [rawProps.children]
            : []),
      )
    }

    // Store in component cache + hot cache for future reuse
    if (!options && values.length === 0) {
      let tagMap = staticComponentCache.get(strings)
      if (!tagMap) {
        tagMap = new Map()
        staticComponentCache.set(strings, tagMap)
      }
      tagMap.set(tag, StaticStyled)
      _hotCache.strings = strings
      _hotCache.tag = tag
      _hotCache.component = StaticStyled
    }

    return register(StaticStyled)
  }

  // ─── Tier 2: Per-definition class caches ──────────────────────────────────
  // Both are key pair → variants (see `ClassEntry`), one variant per set of
  // values of the other props the styles read. 50 identical Items with the same
  // resolved theme → 1 resolve + 49 hits.
  //  - `classCache`: `$rocketstyle` → `$rocketstate` (rocketstyle components).
  //  - `elClassCache`: theme → `$element` (or `$text`) bundle, for the elements
  //    layer (Element's Wrapper / Content, Text). The theme level is
  //    load-bearing: the CSS reads `theme.rootSize` / `theme.breakpoints`, so a
  //    class cached under one theme is wrong under another. Element-layer
  //    interning (`internElementBundle` / `internTextBundle`) gives the bundle
  //    a stable identity across mounts, which is what makes this cache hit.
  // Entries die with their key objects (WeakMap); each pair keeps at most
  // MAX_CLASS_VARIANTS variants, oldest dropped first.
  const classCache: ClassCache = new WeakMap()
  const elClassCache: ClassCache = new WeakMap()

  // DYNAMIC PATH: uses computed() for reactive class derivation.
  //
  // Architecture:
  // - $rocketstyle/$rocketstate may be function ACCESSORS (from rocketstyle)
  //   or plain objects (from direct styled() usage).
  // - When they're accessors, a computed() tracks them so mode/dimension
  //   signal changes produce a new CSS class reactively.
  // - The resolve() itself runs UNTRACKED inside the computed to prevent
  //   exponential cascade from theme deep-reads in interpolation functions.
  // - The computed memoizes by string equality — same CSS class = no DOM update.
  // - Pyreon's built-in renderEffect handles the DOM class attribute update
  //   when the computed value changes.
  //
  // This gives reactive mode/dimension switching WITHOUT per-component effect().
  const DynamicStyled: ComponentFn = (rawPropsIn: Record<string, any>): VNode | null => {
    // `innerRef` → `ref` alias (uniform with @pyreon/elements Element).
    const rawProps = aliasInnerRef(rawPropsIn)
    const themeAccessor = useThemeAccessor()
    const theme = themeAccessor() // snapshot for initial + static path
    const $rs = rawProps.$rocketstyle
    const $rsState = rawProps.$rocketstate
    const isReactiveRS = typeof $rs === 'function'
    const isReactiveState = typeof $rsState === 'function'
    // Reactive layout/text axis — `@pyreon/elements` passes `$element`
    // (Wrapper / Content bundles) and `$text` (Text extraStyles) as function
    // ACCESSORS when any of the feeding props is getter-shaped (compiler
    // `_rp()` → getter — a signal-driven layout/css prop). Mirrors the
    // $rocketstyle / $rocketstate accessor contract exactly: the accessor is
    // read TRACKED inside the computed below, so a signal change re-resolves
    // the class and the renderEffect swaps classList — no remount.
    const $elRaw = rawProps.$element
    const $textRaw = rawProps.$text
    const isReactiveEl = typeof $elRaw === 'function'
    const isReactiveText = typeof $textRaw === 'function'
    // The reactive $element/$text path BYPASSES elClassCache + CPSE:
    //  - elClassCache: per-change accessor results are fresh objects, so the
    //    identity-keyed cache can't hit; worse, a CPSE-agnostic className
    //    stored by a STATIC Element sharing an interned bundle identity would
    //    leak into the reactive path, whose renderEffect only swaps classList
    //    and never merges the per-instance CPSE style vars → broken styles.
    //  - CPSE: same reason — the vars ride finalProps.style, which is written
    //    once at mount; a reactive re-resolve can't update it. Classic
    //    resolution is correct here; sheet.insert dedups by content hash, so
    //    repeated values still share one rule.
    const bypassElCacheAndCpse = isReactiveEl || isReactiveText

    // Helper: resolve CSS + cache result.
    // `rs` and `rsState` are opaque from styler's perspective (the styler can't
    // import rocketstyle types — that would be a circular dep). The body
    // narrows them via `typeof === 'object'` guards before using as WeakMap
    // keys. `t` is the resolved theme object — opaque shape from styler's
    // perspective (consumers augment `DefaultTheme` via declaration merging).
    // CPSE: the current resolve's per-instance vars, surfaced to the static /
    // SSR render paths below. Reset at the top of every doResolve; only set on
    // the non-reactive CPSE paths when the flag is on (else stays null).
    let pendingCpseVars: Record<string, string> | null = null
    // `elVal` / `textVal` are the RESOLVED accessor values when the
    // $element / $text axis is reactive (undefined otherwise — the static
    // values stay on rawProps and flow through the resolveProps spread).
    // The `.set()` calls reached from here are WeakMap CACHE writes, NOT signal
    // updates — `batch()` does not apply.
    // pyreon-lint-disable-next-line pyreon/no-unbatched-updates
    const doResolve = (rs: unknown, rsState: unknown, t: unknown, elVal?: unknown, textVal?: unknown): string => {
      pendingCpseVars = null
      const rsCacheable = !!rs && typeof rs === 'object' && !!rsState && typeof rsState === 'object'
      // Element-layer cache (no rocketstyle objects, but a static `$element` —
      // or, for Text, `$text` — bundle).
      const $el = rawProps.$element ?? rawProps.$text
      // Cached only while no accessor axis is reactive besides the cache key
      // itself, so every other prop the styles read is the raw prop (or the
      // theme) and `current` below sees what the resolve saw.
      const variants = bypassElCacheAndCpse
        ? undefined
        : rsCacheable
          ? variantsFor(classCache, rs, rsState)
          : !isReactiveRS && !isReactiveState && $el && typeof $el === 'object'
            ? variantsFor(elClassCache, t && typeof t === 'object' ? t : NO_THEME, $el)
            : undefined
      const current = (key: PropertyKey): unknown =>
        key === 'theme' ? t : key in rawProps ? rawProps[key as keyof typeof rawProps] : ABSENT
      if (variants) {
        for (const entry of variants) {
          let matches = true
          for (let j = 0; j < entry.keys.length && matches; j++)
            matches = tokenMatches(entry.vals[j], current(entry.keys[j]!))
          // `isLive`: the sheet may have evicted the rule since it was cached;
          // then this resolves again, and re-inserting the same CSS revives it.
          if (!matches || !sheet.isLive(entry.cls)) continue
          if (process.env.NODE_ENV !== 'production' && !rsCacheable)
            _countSink.__pyreon_count__?.('styler.elClassCache.hit')
          // The CPSE vars of the resolve that produced this (value-agnostic)
          // class, so they survive the hit.
          pendingCpseVars = entry.cpse

          return entry.cls
        }
      }

      const resolveProps = {
        ...rawProps,
        ...(isReactiveRS ? { $rocketstyle: rs } : {}),
        ...(isReactiveState ? { $rocketstate: rsState } : {}),
        ...(isReactiveEl ? { $element: elVal } : {}),
        ...(isReactiveText ? { $text: textVal } : {}),
        theme: t,
      }
      // On a cached path, record which props the styles read so the class is
      // cached under their values (the key props included: they always match).
      const { levels, reads } = variants
        ? resolveRecordingReads(css, resolveProps)
        : { levels: css(resolveProps), reads: null }
      // CPSE (non-reactive path only — excludes the rocketstyle classCache
      // path): rewrite the resolved declarations to a value-agnostic rule
      // (`prop: var(--u-…)`) and collect the per-instance values. The agnostic
      // text dedups across distinct values → ONE shared CSS rule (O(1) rules);
      // the value rides as an inline custom property. Flag-off → skipped. Several
      // levels keep their values: a property has one variable on an element, and
      // two levels may set it to two values.
      if (cpseEnabled && cpseRewrite && !bypassElCacheAndCpse && !rsCacheable && levels.length === 1) {
        const vars: Record<string, string> = {}
        const agnostic = cpseRewrite(levels[0]![0], vars)
        if (Object.keys(vars).length > 0) {
          levels[0] = [agnostic, levels[0]![1]]
          pendingCpseVars = vars
        }
      }
      const className = sheet.insertLevels(levels)

      if (variants && reads) {
        if (variants.length >= MAX_CLASS_VARIANTS) variants.shift()
        variants.push({
          cls: className,
          keys: reads,
          vals: reads.map((key) => propToken(current(key))),
          cpse: pendingCpseVars,
        })
      }

      return className
    }

    const finalTag = rawProps.as || rootTag
    const target = domTag(finalTag)

    // SSR fast path — a single render with no client reactivity. Resolve the
    // class once and emit, skipping the `computed` subscription, the `ref`
    // closure, and the `renderEffect` that the client path sets up below. All
    // three are client-only dead weight on the server: `el` is never assigned
    // (refs don't fire during `renderToString`), and no signal changes within
    // one SSR pass — so they allocate per dynamic component and produce zero
    // HTML. The emitted className is byte-identical to the reactive path's
    // initial value (`cssClass()` resolves the same inputs). Mirrors the
    // IS_SERVER variant split in vitus-labs/styler.
    if (IS_SERVER) {
      const className = runUntracked(() =>
        doResolve(
          isReactiveRS ? $rs() : $rs,
          isReactiveState ? $rsState() : $rsState,
          theme,
          isReactiveEl ? $elRaw() : undefined,
          isReactiveText ? $textRaw() : undefined,
        ),
      )
      // `doResolve` may answer from `classCache` / `elClassCache` without
      // touching the sheet — mark the class used by THIS request either way.
      sheet.markUsed(className)
      const finalProps = buildProps(rawProps, className, target, filter)
      // CPSE: surface the per-instance custom properties into the SSR style attr.
      if (pendingCpseVars) mergeCpseStyle(finalProps, pendingCpseVars)

      return h(
        _appComponent(finalTag) as string,
        finalProps,
        ...(Array.isArray(rawProps.children)
          ? rawProps.children
          : rawProps.children != null
            ? [rawProps.children]
            : []),
      )
    }

    // If any axis is reactive, wrap in computed that tracks all of:
    //   1. $rocketstyle accessor (mode + dimension signals)
    //   2. $rocketstate accessor (state descriptor)
    //   3. $element / $text accessors (elements-layer reactive layout/css)
    //   4. themeAccessor (user-preference theme swap)
    // The resolve itself runs UNTRACKED to prevent exponential cascade.
    const hasReactive = isReactiveRS || isReactiveState || isReactiveEl || isReactiveText
    const cssClass = hasReactive
      ? computed(
          () => {
            // TRACKED reads:
            const rs = isReactiveRS ? $rs() : $rs
            const rsState = isReactiveState ? $rsState() : $rsState
            const elVal = isReactiveEl ? $elRaw() : undefined
            const textVal = isReactiveText ? $textRaw() : undefined
            const t = themeAccessor() // TRACKED — theme swap

            // UNTRACKED: resolve + sheet insert
            return runUntracked(() => doResolve(rs, rsState, t, elVal, textVal))
          },
          { equals: (a, b) => a === b },
        )
      : null

    // Initial class: computed (reactive) or direct resolve (static)
    const className = cssClass ? cssClass() : doResolve($rs, $rsState, theme)
    // The element gets a changed class from `swapClass` below, through the ref.
    // `passes`: that is certain, so the class can stay text. Otherwise it is a
    // getter, and when the swap did not reach the class, `missed` runs the
    // bindings that read it again. They read the class itself untracked: a binding
    // writes the whole attribute, and what other code added to it would be lost.
    const passes = passesClass(finalTag, rawProps.tag)
    const missed = cssClass && !passes ? signal({}) : null
    const generated = cssClass
      ? () => {
          missed?.()

          return runUntracked(cssClass)
        }
      : className
    const finalProps = buildProps(rawProps, generated, target, filter, passes)
    // CPSE: surface the per-instance custom properties into the client style
    // attr (static / Element path only — `!cssClass` excludes the reactive
    // rocketstyle path, which stays classic).
    if (!cssClass && pendingCpseVars) mergeCpseStyle(finalProps, pendingCpseVars)

    // Reactive path: lightweight renderEffect that reads the pre-computed
    // class string and swaps it on the element. The expensive resolve() already
    // happened inside the computed — this renderEffect only does: read
    // string → compare → swap.
    if (cssClass) {
      let el: Element | null = null
      let currentClassName = className

      const originalRef = finalProps.ref
      const refWrapper = (node: Element | null) => {
        el = node
        // The class may have changed before the element was there.
        if (className !== currentClassName) swapClass(node, className, currentClassName, passes)
        // Dev: the class binding's first run could not see its element (it runs
        // before the ref attaches, and the tag may be a component, as for every
        // rocketstyle component). Name it now, through the computed it reads,
        // so production holds no handle to the binding.
        if (process.env.NODE_ENV !== 'production' && node) _rdLabelSubscribers(cssClass, 'class', node)
        if (originalRef) {
          // A valid `RefProp` is only ever a function or a `{ current }`
          // object, so the final `else` (truthy ref that is neither) is
          // unreachable — kept as a defensive guard, ignored for coverage.
          /* v8 ignore else */
          if (typeof originalRef === 'function') originalRef(node)
          else if (typeof originalRef === 'object') (originalRef as Ref<Element>).current = node
        }
      }
      // DEFINE, don't assign. A prop-derived `ref`/`innerRef` (e.g.
      // `innerRef={props.innerRef}`) arrives as a getter-ONLY descriptor
      // (the compiler `_rp`-wraps it, `makeReactiveProps` makes it a getter),
      // and `buildProps` descriptor-copies it — so a plain `finalProps.ref = …`
      // assignment throws `Cannot set property ref … which has only a getter`,
      // taking down the whole styled subtree. `Object.defineProperty` redefines
      // it as a data property (the descriptor is `configurable`). This is the
      // "companion writes must use defineProperty, not assignment" rule from
      // anti-patterns.md — the site slipped through.
      Object.defineProperty(finalProps, 'ref', {
        value: refWrapper,
        writable: true,
        enumerable: true,
        configurable: true,
      })

      renderEffect(() => {
        // Dev: name this the CLASS binding it is in the reactive graph. Its
        // first run writes nothing (the ref has not attached yet; the initial
        // class rides on the props), so no runtime setter reports it and it
        // read as an anonymous effect — the binding that carries a rocketstyle
        // component's variant / size / state. Only the first run's frame
        // records; later runs pay one compare. Noted in the body rather than
        // labelled through the returned disposer so production keeps no extra
        // variable per instance.
        if (process.env.NODE_ENV !== 'production') _rdNoteTarget(target || el, 'class')
        const newClass = cssClass() // reads computed — O(1), just string
        if (newClass === currentClassName) return
        if (!swapClass(el, currentClassName, newClass, passes)) missed?.set({})
        currentClassName = newClass
      })
    }

    return h(
      _appComponent(finalTag) as string,
      finalProps,
      ...(Array.isArray(rawProps.children)
        ? rawProps.children
        : rawProps.children != null
          ? [rawProps.children]
          : []),
    )
  }

  return register(DynamicStyled)
}

/** Factory function: styled(tag) returns a tagged template function. */
const styledFactory = (tag: Tag, options?: StyledOptions) => {
  const templateFn = (strings: TemplateStringsArray, ...values: Interpolation[]) =>
    createStyledComponent(tag, strings, values, options)

  return templateFn
}

/**
 * Main styled export. Supports both calling conventions:
 * - `styled('div')` or `styled(Component)` → returns tagged template function
 * - `styled('div', { shouldForwardProp })` → with custom prop filtering
 * - `styled.div` → shorthand via Proxy (no options)
 */
// Cache template functions per tag to avoid closure allocation on every Proxy get
const proxyCache = new Map<string, TagTemplateFn>()

/**
 * Generic tagged template function returned by `styled(tag)` and `styled.tag`.
 *
 * Accepts an optional type parameter `<P>` for consumer-defined props
 * (typically transient $-prefixed props that aren't forwarded to the DOM).
 *
 * @example
 * const Box = styled('div')<{ $color: string }>`
 *   background: ${(props) => props.$color};
 * `
 * <Box $color="red" />  // $color is required and typed
 */
type TagTemplateFn = <P extends object = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: Interpolation<P>[]
) => ComponentFn<P & Record<string, unknown>>

type HtmlTags =
  | 'a'
  | 'abbr'
  | 'address'
  | 'article'
  | 'aside'
  | 'audio'
  | 'b'
  | 'blockquote'
  | 'body'
  | 'br'
  | 'button'
  | 'canvas'
  | 'caption'
  | 'code'
  | 'col'
  | 'colgroup'
  | 'dd'
  | 'details'
  | 'div'
  | 'dl'
  | 'dt'
  | 'em'
  | 'fieldset'
  | 'figcaption'
  | 'figure'
  | 'footer'
  | 'form'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'head'
  | 'header'
  | 'hr'
  | 'html'
  | 'i'
  | 'iframe'
  | 'img'
  | 'input'
  | 'label'
  | 'legend'
  | 'li'
  | 'link'
  | 'main'
  | 'mark'
  | 'menu'
  | 'meta'
  | 'nav'
  | 'ol'
  | 'optgroup'
  | 'option'
  | 'output'
  | 'p'
  | 'picture'
  | 'pre'
  | 'progress'
  | 'q'
  | 'section'
  | 'select'
  | 'small'
  | 'source'
  | 'span'
  | 'strong'
  | 'style'
  | 'sub'
  | 'summary'
  | 'sup'
  | 'svg'
  | 'table'
  | 'tbody'
  | 'td'
  | 'template'
  | 'textarea'
  | 'tfoot'
  | 'th'
  | 'thead'
  | 'time'
  | 'tr'
  | 'u'
  | 'ul'
  | 'video'

export type StyledFunction = ((tag: Tag, options?: StyledOptions) => TagTemplateFn) & {
  [K in HtmlTags]: TagTemplateFn
}

// Proxy is needed to support styled.div`...` syntax; the cast bridges
// styledFactory's call signature to StyledFunction which adds HTML tag properties.
// Proxy target uses `as any` because TS can't resolve Proxy<StyledFunction> with mapped types
export const styled: StyledFunction = /* @__PURE__ */ new Proxy(styledFactory as any, {
  get(_target: unknown, prop: string) {
    if (prop === 'prototype' || prop === '$$typeof') return undefined
    // styled.div`...`, styled.span`...`, etc.
    let fn = proxyCache.get(prop)
    if (!fn) {
      // The arrow's `Interpolation[]` arg shape can't be expressed as the
      // generic `<P>(strings, ...values: Interpolation<P>[])` of TagTemplateFn
      // (no generic arrow inside a Proxy handler), but the call signature is
      // structurally compatible — the inner `createStyledComponent` accepts
      // any-P interpolations. Cast bridges the variance at the assignment.
      fn = ((strings: TemplateStringsArray, ...values: Interpolation[]) =>
        createStyledComponent(prop, strings, values)) as TagTemplateFn
      proxyCache.set(prop, fn)
    }

    return fn
  },
})
