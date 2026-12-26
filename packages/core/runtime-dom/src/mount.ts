import type {
  ComponentFn,
  ForProps,
  LifecycleHooks,
  NativeItem,
  Props,
  RefProp,
  VNode,
  VNodeChild,
} from '@pyreon/core'
import {
  EMPTY_PROPS,
  ForSymbol,
  Fragment,
  makeReactiveProps,
  mergeProps,
  reportError,
  SuspenseBoundaryContext,
  useContext,
} from '@pyreon/core'
import {
  dispatchToErrorBoundary,
  propagateError,
  _childText,
  _hostVNode,
  _isStructuralChild,
  _isVNodeLike,
  _isNativeItem, NATIVE_MARK,
  VNODE_MARK,
  _devMarkOwnerAlias,
  _runHooked,
  _takeHooks,
  PortalSymbol,
  type PortalVNodeProps,
} from '@pyreon/core/internal'
import {
  batch,
  effectScope,
  getContextOwner,
  runUntracked,
  runWithContextOwner,
  setContextOwner,
  setCurrentScope,
  type EffectScope,
  type RunCapture,
} from '@pyreon/reactivity'
import {
  _noopDispose,
  _rdDropBinding,
  _rdLabelBinding,
  _currentScope,
  _devOwner,
  _directRunner,
  _swapPendingOwner,
  _abortOwnerFrame,
  _closeOwnerFrame,
  _leaveOwnerFrame,
  _of,
  _openOwnerFrame,
  _ownEnd,
  _renderBind,
  _captureRun,
  _dropRun,
  _isAsked,
  _frameReads,
  _captureOwners,
  _ownContent,
  _releaseRun,
  _t,
} from '@pyreon/reactivity/internal'
import { _at, _call, _enter, _inParent, _into, _rootAt, childNsOfForeign, MATHML_NS, NS_HTML, NS_MATHML, NS_SVG, readChildNs, SVG_NS, warnPlaced } from './child-ns'
import { _take } from './late'
import { setupDelegation } from './delegate'
import type { LiveFragment } from './live-fragment'
import { guardTeardown, releaseRef } from './teardown'
import { portalHost } from './portal-targets'
import { _adoptParkedText, _parkedPending } from './parked-text'
import { _adoptingCompiledBind, _noteReads, reportFirstContent, reportFirstText } from './hydration-debug'
import { textChanged, textValue, type TextValue } from './text-value'
import { _devInspectable, registerComponent, unregisterComponent } from './devtools'
import { _takePendingForAdoption, detachNode, mountFor, mountKeyedList, mountReactive } from './nodes'
import type { FirstRun } from './nodes'
import { applyProps, applySelectValueProp } from './props'
import { suspenseAttachOf } from './suspense-boundary'

// Dev-mode gate: see `pyreon/no-process-dev-gate` lint rule for why this
// uses `import.meta.env.DEV` instead of `typeof process !== 'undefined'`.
// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

type Cleanup = () => void

export const noop: Cleanup = () => {
  /* noop */
}

// When > 0, we're mounting children inside an element — child cleanups can skip
// DOM removal (parent element removal handles it). This avoids allocating a
// removeChild closure for every nested element that has no reactive work.
let _elementDepth = 0

// Stack tracking which component is currently being mounted (depth-first order).
// Used to infer parent/child relationships for DevTools.
// Only allocated in dev — production mounts skip devtools entirely.
let _mountingStack: string[] | undefined
if (process.env.NODE_ENV !== 'production') _mountingStack = []
// Component scope → its devtools id (dev only). A WeakMap, so an entry goes
// with its scope; nothing to evict by hand.
let _devScopeIds: WeakMap<EffectScope, string> | undefined
if (process.env.NODE_ENV !== 'production') _devScopeIds = new WeakMap()

/**
 * Mount a single child into `parent`, inserting before `anchor` (null = append).
 * Returns a cleanup that removes the node(s) and disposes all reactive effects.
 *
 * This function is the hot path — all child types are handled inline to avoid
 * function call overhead in tight render loops (1000+ calls per list render).
 */
/**
 * `_setChild` / `_setChildAt` are emitted as STATEMENTS — the compiled template
 * never receives a cleanup from them — so what they mount (an accessor's
 * binding, a VNode's components) is owned by the ambient scope instead: the
 * component's, or a `<For>` row's collector. Template bindings proper are
 * owned by the template's cleanup and never register with the scope (see
 * "Template-owned bindings" in @pyreon/reactivity), so this is the one place
 * a mount made inside a template bind hands its cleanup to the scope.
 */
export function ownByScope(cleanup: () => void): void {
  if (cleanup !== noop && cleanup !== _noopDispose) _currentScope()?.add(cleanup)
}

/**
 * Mount content that a REACTIVE BOUNDARY owns and removes itself — the range a
 * `mountReactive` run renders, a `TransitionGroup` item, `KeepAlive`'s
 * children, the polymorphic text core's subtree. Always at element depth 0, so
 * every cleanup it returns is a real remover.
 *
 * The depth window (`_elementDepth > 0` → effect-only cleanups) is valid only
 * for children mounted SYNCHRONOUSLY by the element being built, which leave
 * with it. A boundary's effect does not run only there: a component that
 * writes a signal during its setup re-runs an earlier sibling boundary right
 * then, inside the parent element's children loop, and that run used to
 * inherit the parent's depth — its content got no-op cleanups, so a later run
 * of the boundary that rendered nothing left the old nodes in the document.
 * Every boundary mounts through this, so no run of any of them can.
 *
 * Content that THROWS while it is mounted leaves nothing behind: what it had
 * bound ends (nobody else holds those ends, they would run after the unmount),
 * and the nodes it had put between `before` and the anchor go.
 */
export function mountOwned(
  child: VNodeChild | VNodeChild[] | (() => VNodeChild | VNodeChild[]),
  parent: Node,
  anchor: Node | null,
): Cleanup {
  const prevDepth = _elementDepth
  const before = anchor ? anchor.previousSibling : parent.lastChild
  const frame = _openOwnerFrame()
  _elementDepth = 0
  try {
    const end = mountChild(child, parent, anchor)
    _leaveOwnerFrame(frame)

    return end
  } catch (err) {
    _abortOwnerFrame(frame)
    // Forwards from `before`: were it gone from the page, this finds nothing to remove.
    let node: ChildNode | null
    while ((node = before ? before.nextSibling : parent.firstChild) && node !== anchor) parent.removeChild(node)
    throw err
  } finally {
    _elementDepth = prevDepth
  }
}

/**
 * Mount a STATIC child (a value, never an accessor) as part of a freshly built
 * element — the same depth window `mountElement` gives its own children, so
 * descendants return effect-only cleanups and their DOM leaves with the
 * ancestor as a unit instead of one `removeChild` each.
 *
 * Exists for the compiled template's slots and holes: `_tpl` binds run outside
 * `mountElement`, so `<div class="list">{children}</div>` — the ordinary list
 * container, a static array of 500 component rows — used to hand every row a
 * real remover. On teardown that was 500 individual `removeChild` calls, each
 * a style-invalidating DOM mutation on a live tree, before the container was
 * itself removed: 64% of the dispose-500 board's Pyreon time (43µs of 66µs
 * on-CPU, 116µs wall against 26µs for the same rows mounted through `h()`).
 *
 * Only for values. A FUNCTION child is a reactive boundary that re-renders its
 * range and must own real removers (`mountReactive` resets the depth itself),
 * so callers keep it on `mountChild`.
 */
export function mountChildAsUnit(
  child: VNodeChild | VNodeChild[],
  parent: Node,
  anchor: Node | null,
): Cleanup {
  _elementDepth++
  try {
    return mountChild(child, parent, anchor)
  } finally {
    _elementDepth--
  }
}

/** `mountChild` into a parent this mount did not come from (a container, a portal target), which may be in SVG. */
export function mountRoot(child: VNodeChild | VNodeChild[], parent: Node, anchor: Node | null): Cleanup {
  const prev = _enter(_rootAt(parent))
  try {
    return mountChild(child, parent, anchor)
  } finally {
    _enter(prev)
  }
}

/** A compiled element (`_tpl`, `createTemplate`): a late one is built here. */
function mountNative(item: NativeItem, parent: Node, anchor: Node | null): Cleanup {
  let native: NativeItem | VNode
  let el: HTMLElement
  const ownerFrame = _openOwnerFrame()
  try {
    // The namespace of a root whose tag HTML shares with SVG is `parent`'s (#5285).
    native = _take(item, parent)
    // Read here: this read builds an element that was made while the page hydrates.
    el = (native as NativeItem).el
  } catch (err) {
    // It is caught like a component that throws here.
    _abortOwnerFrame(ownerFrame)
    if (dispatchToErrorBoundary(err)) return noop
    throw err
  }
  _leaveOwnerFrame(ownerFrame)
  if (!_isNativeItem(native)) return mountChild(native, parent, anchor)
  if (process.env.NODE_ENV !== 'production') warnPlaced(native, parent)
  const { cleanup } = native
  parent.insertBefore(el, anchor)
  if (_elementDepth > 0) return cleanup ?? noop
  if (!cleanup) return () => detachNode(el)

  return () => {
    cleanup()
    detachNode(el)
  }
}

export function mountChild(
  child: VNodeChild | VNodeChild[] | (() => VNodeChild | VNodeChild[]),
  parent: Node,
  anchor: Node | null = null,
): Cleanup {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.mountChild')
  // A finished boundary or component hands its end to the build around it (`_ownEnd`).
  const mark = _of.l.length
  // Reactive accessor — function that reads signals
  if (typeof child === 'function') {
    return _ownEnd(mark, mountAccessorChild(child as () => VNodeChild | VNodeChild[], parent, anchor))
  }

  // Array of children (e.g. from .map())
  if (Array.isArray(child)) return mountChildren(child, parent, anchor)

  // Nothing to render
  // `true` too: booleans render nothing (shared child-text rule, `_childText`).
  if (child == null || typeof child === 'boolean') return noop

  // Primitive — text node (static, no reactive effects to tear down).
  if (typeof child !== 'object') {
    // A number reaches the DOM unconverted: JS-side Number→String grows V8's
    // Number→String cache to ~64 KB for good (see `_replaceText` in template.ts);
    // `createTextNode` converts it per the spec without touching that cache.
    const tn = document.createTextNode(typeof child === 'number' ? (child as unknown as string) : String(child))
    parent.insertBefore(tn, anchor)
    // `_elementDepth > 0` → this text is a child of a freshly-built element
    // removed as a unit, so a per-node remover is redundant (noop). BUT at depth 0
    // the text was mounted directly into a LIVE parent through a reactive
    // boundary, whose teardown removes children INDIVIDUALLY via their cleanups —
    // a noop there ORPHANS the text node (`() => cond ? <>a b</> : 'x'` rendered
    // "abx"). Mirrors the reactive-text fast path's own `_elementDepth` gate.
    if (_elementDepth > 0) return noop

    return () => detachNode(tn)
  }

  // One read of the mark tells the three kinds of object apart: a NativeItem, a
  // VNode, and everything else, which is TEXT (see `vnode-mark.ts` in core).
  const kind = (child as VNode | NativeItem).$$pyreon
  if (kind === NATIVE_MARK) return mountNative(child as unknown as NativeItem, parent, anchor)

  // A `Date`, a plain object: its text, by the shared child-text rule, as SSR
  // and the compiled path render it.
  if (kind !== VNODE_MARK) return mountChild(_childText(child), parent, anchor)

  // VNode — element, component, fragment, For, Portal
  const vnode = child as VNode

  if (vnode.type === Fragment) return mountFragment(vnode, parent, anchor)

  if (vnode.type === (ForSymbol as unknown as string)) {
    // The compiler wraps `<For each={signal}>` in `_rp(() => signal())`, so
    // `props.each` is a getter returning the resolved array, not the function.
    // Destructuring would eagerly capture the array, breaking reactivity and
    // crashing mountFor (which calls `source()`). Read it lazily so the getter
    // fires inside mountFor's effect. User-written `each={() => fn()}` still
    // works — props.each is then the function itself.
    const props = vnode.props as unknown as ForProps<unknown>
    const initialEach = props.each
    const source: () => readonly unknown[] =
      typeof initialEach === 'function'
        ? initialEach
        : () => props.each as readonly unknown[]
    const prevDepth = _elementDepth
    _elementDepth = 0
    const cleanup = mountFor(
      source,
      props.by,
      props.children,
      parent,
      anchor,
      mountChild,
      // One-shot hydration-adoption handoff — non-null only when hydrate.ts
      // set it synchronously before dispatching this <For> vnode.
      _takePendingForAdoption(),
      // Inside a freshly built element, the element's removal takes the rows
      // with it — so the For's teardown may skip its own (see `detachNode`).
      prevDepth > 0,
    )
    _elementDepth = prevDepth

    return _ownEnd(mark, cleanup)
  }

  if (vnode.type === (PortalSymbol as unknown as string)) return mountPortal(vnode)

  if (typeof vnode.type === 'function') {
    return _ownEnd(mark, mountComponent(vnode as VNode & { type: ComponentFn }, parent, anchor))
  }

  // A VNode whose type is not mountable warns in dev and renders nothing; in
  // production it falls through to `mountElement`.
  if (process.env.NODE_ENV !== 'production' && typeof vnode.type !== 'string') {
    console.warn(invalidTypeMessage(vnode.type))

    return noop
  }

  return mountElement(_hostVNode(vnode), parent, anchor)
}

function invalidTypeMessage(type: unknown): string {
  return (
    `[Pyreon] Invalid VNode type: expected a string tag or component function, ` +
    `received ${typeof type} (${String(type)}). ` +
    `This usually means you passed an object or class instead of a component function.`
  )
}

/** A `<Portal>` brings its own mount function, so an app without one does not bundle it. */
function mountPortal(vnode: VNode): Cleanup {
  const { _mount } = vnode.props as Partial<PortalVNodeProps>
  if (_mount) return _mount(vnode.props as unknown as PortalVNodeProps, mountRoot, setupDelegation, portalHost)
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      '[Pyreon] A vnode of the Portal type was built by hand, so it renders nothing. Use `<Portal>` or `Portal({ target, children })` ' +
        'from `@pyreon/core`.',
    )
  }

  return noop
}

// ─── Element ─────────────────────────────────────────────────────────────────

// Void elements that cannot have children
const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

// ─── Element namespace ───────────────────────────────────────────────────────
//
// An h() element's namespace comes from the PARENT it is inserted into, the way
// the HTML parser's tree construction decides it: inside SVG content an element
// is SVG (except below `<foreignObject>`, an HTML integration point), inside
// MathML it is MathML (except below a text integration point — `mi`, `mo`, `mn`,
// `ms`, `mtext` — or an `annotation-xml` with an HTML encoding), and in HTML
// content only `<svg>` and `<math>` open a foreign subtree.
//
// The parent is the only source that is right for EVERY entry point. A depth
// counter plus a tag list (what this replaced) only knew about ancestors mounted
// in the same synchronous pass, so anything mounted LATER into an existing
// `<svg>` — a `<Show>` branch, a reactive child, a `<For>` row, a slot, the
// fresh mount after a hydration mismatch — fell back to the list, and every SVG
// element missing from it (`feDropShadow`, `feFuncA`, `mpath`, `switch`, …)
// became an inert HTML element. The counter also put HTML below
// `<foreignObject>` in the SVG namespace (#4453).
//
// Cost on the common path: while `mountElement` builds an element's children,
// that element and its children's namespace are held in two module slots, so a
// nested child resolves by an identity compare — no DOM read. Only a mount into
// some OTHER parent (a top-level or late mount) reads `parent.namespaceURI`, plus
// `localName` when the parent is foreign. The slots are restored when the
// element's children are done, so they never outlive the synchronous pass.

let _nsParent: Node | null = null
let _nsChildren = NS_HTML

function childNsOf(parent: Node): number {
  if (parent === _nsParent) return _nsChildren

  return readChildNs(parent)
}

function createElementIn(ns: number, tag: string): Element {
  if (ns === NS_HTML) {
    if (tag === 'svg') return document.createElementNS(SVG_NS, tag)
    if (tag === 'math') return document.createElementNS(MATHML_NS, tag)
    return document.createElement(tag)
  }
  if (ns === NS_SVG) return document.createElementNS(SVG_NS, tag)
  // MathML content: `<svg>` (inside `annotation-xml`) is SVG, the rest MathML.
  // Not modelled: the parser keeps `mglyph`/`malignmark` MathML directly below
  // a text integration point; here they follow the HTML rule like any tag.
  if (tag === 'svg') return document.createElementNS(SVG_NS, tag)

  return document.createElementNS(MATHML_NS, tag)
}

/** The namespace URI `createElementIn(ns, tag)` gives, without asking the DOM. */
function nsUriOf(ns: number, tag: string): string | null {
  if (ns === NS_SVG) return SVG_NS
  if (tag === 'svg') return SVG_NS
  if (ns === NS_MATHML || tag === 'math') return MATHML_NS


  return null
}

function mountElement(vnode: VNode, parent: Node, anchor: Node | null): Cleanup {
  const tag = vnode.type as string
  const parentNs = childNsOf(parent)
  const el = createElementIn(parentNs, tag)

  if (process.env.NODE_ENV !== 'production' && (vnode.children?.length ?? 0) > 0 && VOID_ELEMENTS.has(vnode.type as string)) {
    console.warn(
      `[Pyreon] <${vnode.type as string}> is a void element and cannot have children. ` +
        'Children passed to void elements will be ignored by the browser.',
    )
  }

  // Skip applyProps entirely when props is the shared empty sentinel (identity check — no allocation)
  const props = vnode.props
  // `<select value>` is excluded from the pre-children pass and applied
  // AFTER mountChildren below (PZ-09) — see applySelectValueProp.
  const isSelect = tag === 'select'
  let propCleanup: Cleanup | null =
    props !== EMPTY_PROPS ? applyProps(el, props, isSelect ? 'value' : undefined) : null

  // Mount children inside element context — nested elements can skip DOM removal closures.
  // The element's own children resolve their namespace from the slots below
  // without touching the DOM; an HTML element in HTML content (the common case)
  // decides it with two compares.
  const prevNsParent = _nsParent
  const prevNsChildren = _nsChildren
  _nsParent = el
  _nsChildren =
    parentNs === NS_HTML && tag !== 'svg' && tag !== 'math'
      ? NS_HTML
      : childNsOfForeign(el, nsUriOf(parentNs, tag), tag)
  _elementDepth++
  let childCleanup: Cleanup
  const prevInto = _into
  if (_nsChildren !== NS_HTML) _enter(el)
  try {
    childCleanup = mountChildren(vnode.children ?? [], el, null)
  } finally {
    _elementDepth--
    if (_into !== prevInto) _enter(prevInto)
    _nsParent = prevNsParent
    _nsChildren = prevNsChildren
  }

  // `<select value>` — deferred until after children (PZ-09): the property
  // assignment selects a matching <option>, so the options must exist first. Runs
  // while the element is still detached, which property assignment supports. The
  // cleanup chains into propCleanup so downstream branches are unchanged.
  if (isSelect && 'value' in props) {
    const prior = propCleanup
    const valueCleanup = applySelectValueProp(el, props)
    propCleanup = prior
      ? () => {
          prior()
          valueCleanup()
        }
      : valueCleanup
  }

  parent.insertBefore(el, anchor)

  // Populate ref after the element is in the DOM
  const ref = props.ref as RefProp<Element> | null | undefined
  if (ref) {
    if (typeof ref === 'function') ref(el)
    else ref.current = el
  }

  if (!propCleanup && childCleanup === noop && !ref) {
    if (_elementDepth > 0) return noop
    return () => detachNode(el)
  }

  if (_elementDepth > 0) {
    if (!ref && !propCleanup) return childCleanup
    if (!ref && propCleanup)
      return () => {
        propCleanup()
        childCleanup()
      }
    const refToClean = ref

    return () => {
      releaseRef(refToClean)
      if (propCleanup) propCleanup()
      childCleanup()
    }
  }

  return () => {
    releaseRef(ref)
    if (propCleanup) propCleanup()
    childCleanup()
    detachNode(el)
  }
}

// ─── Component ───────────────────────────────────────────────────────────────

/**
 * Dev-only (PZ-10): diagnose the `props.X is not a function` setup throw
 * caused by Pyreon's reactive-prop auto-unwrap.
 *
 * `foo={expr}` with a compiler-visible signal compiles to `_rp(() => expr)`;
 * `makeReactiveProps` converts the branded thunk into a property GETTER, so
 * `props.foo` is already the current VALUE. A child that types the prop as
 * `() => T` and calls `props.foo()` throws — and the failure is INTERMITTENT
 * across call sites (raw arrows / hook-returned callables pass through
 * un-wrapped and work), which makes it the worst-DX variant of this class.
 *
 * The diagnosis requires BOTH signals to agree: the TypeError message names
 * the prop AND the merged props object carries a GETTER descriptor for that
 * exact name — a plain data prop (or an unrelated identifier that happens to
 * match) never triggers it. Only called inside the bare
 * `process.env.NODE_ENV` dev gate, so it tree-shakes out of production
 * bundles (locked by `dev-gate-treeshake.test.ts`).
 */
function diagnoseReactivePropCall(
  err: unknown,
  props: Record<string, unknown>,
  componentName: string,
): string | null {
  if (!(err instanceof TypeError)) return null
  const m = /(\w+) is not a function/.exec(err.message)
  if (!m) return null
  const propName = m[1] as string
  if (!Object.getOwnPropertyDescriptor(props, propName)?.get) return null

  return (
    `[Pyreon] <${componentName}> called props.${propName} as a function, but '${propName}' is a ` +
    `compiler-wrapped reactive prop — Pyreon auto-unwraps it to its current VALUE. Type the prop ` +
    `as the value and read props.${propName} in a reactive scope; if you need a lazy accessor, ` +
    `have the caller pass an explicit arrow (${propName}={() => value}).`
  )
}

/**
 * The props object a component runs with — the ONE builder shared by
 * `mountComponent` and `hydrateComponent`, so the two paths cannot drift.
 *
 * Positional children (`h(Comp, props, ...children)`) are merged into
 * `props.children` by DESCRIPTOR copy (`mergeProps`), then compiler-emitted
 * `_rp(() => expr)` thunks become getters (`makeReactiveProps`). An object
 * spread here would fire every getter already on `vnode.props` — e.g. a
 * component forwarding its own props with `h(Inner, props, 'label')` — and
 * freeze the value, so the child would stop tracking the signal.
 */
export function componentProps(vnode: VNode): Record<string, unknown> {
  const props = vnode.props as Record<string, unknown>
  const children = vnode.children ?? []
  const raw =
    children.length > 0 && props.children === undefined
      ? mergeProps(props, { children: children.length === 1 ? children[0] : children })
      : props

  return raw === EMPTY_PROPS ? raw : makeReactiveProps(raw)
}

function mountComponent(
  vnode: VNode & { type: ComponentFn },
  parent: Node,
  anchor: Node | null,
): Cleanup {
  // Owner chain: this component's scope links to the parent owner so
  // `useContext()` resolves up the tree once the scope becomes an owner (on
  // its first `provide()`); the owner is restored on every exit path. Kept
  // SEPARATE from `setCurrentScope` (effect tracking) so the two concerns
  // don't interfere.
  //
  // The per-component `EffectScope` is still allocated EAGERLY (lazy
  // ALLOCATION was measured and rejected for speed in 2026-08: it needs a
  // materialize branch in `getCurrentScope()` / `getContextOwner()`, which run
  // far more often than once per component). What changed is RETENTION: the
  // scope becomes the context owner only on the setup's first `provide()`, and
  // a scope that is empty at the end of the mount, never an owner and never
  // handed out through `getCurrentScope()` is dropped instead of being kept by
  // the unmount closure (`_isDroppable` below). The hooks object is lazy too
  // (`_runHooked` in `@pyreon/core`).
  const prevOwner = getContextOwner()
  // RESTORED on every exit, never reset to null: a component can mount while
  // another scope is current (inside a parent's onMount via a signal write
  // that flips a <Show>, inside a <For> row's collector, inside a parent's
  // compiled template), and nulling it there left everything that scope's
  // owner created afterwards with no owner — never disposed.
  const prevScope = _currentScope()
  const scope = effectScope()
  scope._parent = prevOwner
  // LAZY CONTEXT OWNER: `scope` becomes the context owner only when the setup
  // calls `provide()` (`_claimContextOwner`). Until then the owner stays the
  // parent's, so this component's children chain straight to the nearest
  // provider and nothing retains `scope` as their `_parent`. The pending frame
  // is saved here and restored on every exit.
  const prevPending = _swapPendingOwner(scope)
  const prevLate = process.env.NODE_ENV !== 'production' ? _devEnterLate(prevPending) : false
  setCurrentScope(scope)
  // Template bindings built by this setup and render are owned by the cleanups
  // they are returned to, not by `scope`. The frame is their owner on the
  // error paths below, where no cleanup is ever handed out (see
  // "Template-owned bindings" in @pyreon/reactivity's effect.ts).
  const ownerFrame = _openOwnerFrame()

  let hooks: LifecycleHooks
  let output: VNodeChild

  const componentName = (vnode.type.name || 'Anonymous') as string

  // Devtools: generate ID + track parent/child hierarchy (dev only).
  // In production, compId/devParentId are never assigned — Vite tree-shakes
  // all __DEV__ blocks + the devtools module import to zero bytes.
  let compId: string | undefined
  let devParentId: string | null | undefined
  if (process.env.NODE_ENV !== 'production') {
    compId = `${componentName}-${Math.random().toString(36).slice(2, 9)}`
    // The parent is the nearest component up the OWNER chain. The mounting
    // stack alone is empty when a reactive update mounts a component later
    // (a <For> row added, a <Show> turning on, a route change), which made
    // every such component a root in the devtools tree.
    let ownerId: string | undefined
    for (let o: EffectScope | null = prevOwner; o !== null && ownerId === undefined; o = o._parent) {
      ownerId = _devScopeIds!.get(o)
    }
    devParentId = ownerId ?? _mountingStack![_mountingStack!.length - 1] ?? null
    _devScopeIds!.set(scope, compId)
    _mountingStack!.push(compId)
  }
  // The owner during setup and render stays the parent's (already current —
  // production writes nothing). Dev swaps in a contextless alias of it that
  // devtools can map back to this component — see `devSetupOwner`.
  if (process.env.NODE_ENV !== 'production') setContextOwner(devSetupOwner(prevOwner, compId!))

  // Built INSIDE the try: every frame above (scope, owner, pending owner, owner
  // frame, dev mounting stack) is restored by the catch, so a props builder
  // that throws (a Proxy props object, a throwing getter) is contained exactly
  // like a throwing setup instead of leaving those frames set.
  let mergedProps: Record<string, unknown> | undefined
  const prevInto = _into
  if (prevInto !== null) _enter(parent)
  try {
    mergedProps = componentProps(vnode)
    output = _runHooked(vnode.type, mergedProps)
    hooks = _takeHooks()
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') _mountingStack!.pop()
    setCurrentScope(prevScope)
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    _abortOwnerFrame(ownerFrame)
    scope.dispose()
    reportFailure(componentName, 'setup', err, vnode.props)
    const handled = dispatchToErrorBoundary(err, true)
    if (!handled) logFailure(componentName, 'setup', err)
    if (process.env.NODE_ENV !== 'production') {
      // PZ-10: "props.X is not a function", caused by the reactive-prop
      // auto-unwrap. Printed even when an ErrorBoundary handled the throw — the
      // fallback can't explain the root cause. Fires at most once per mount.
      const diagnosis =
        mergedProps === undefined ? null : diagnoseReactivePropCall(err, mergedProps, componentName)
      if (diagnosis) console.error(diagnosis)
      if (!handled) {
        const overlay = document.createElement('pre')
        overlay.style.cssText =
          'color:#e53e3e;background:#fff5f5;padding:12px;border:2px solid #e53e3e;border-radius:6px;font-size:12px;margin:4px;font-family:monospace;white-space:pre-wrap;word-break:break-word'
        const e = err as Error
        overlay.textContent = `[${componentName}] ${e.message ?? err}\n${
          diagnosis ? `${diagnosis}\n` : ''
        }${e.stack ?? ''}`
        parent.insertBefore(overlay, anchor)

        return () => overlay.remove()
      }
    }

    return noop
  } finally {
    setCurrentScope(prevScope)
    if (prevInto !== null) _enter(prevInto)
  }
  // Setup returned: any `provide()` from here on runs after children chained
  // past this component (dev warning in `provide`).
  if (process.env.NODE_ENV !== 'production') _devOwner!.late = true

  if (process.env.NODE_ENV !== 'production' && output != null && typeof output === 'object') {
    if (!(output instanceof Promise) && !Array.isArray(output) && !_isVNodeLike(output)) {
      // An object that is not a VNode, a NativeItem (from `_tpl`), an array
      // (from a fragment) or a Promise.
      console.warn(
        `[Pyreon] Component <${componentName}> returned an invalid value. Components must return a VNode, string, null, function, Promise, or array.`,
      )
    }
  }

  if (hooks.update) {
    for (const fn of hooks.update) scope.addUpdateHook(fn)
  }

  // Async component support — parity with `renderToString`, which awaits Promise
  // outputs. Insert a placeholder comment at the mount point, then mount the
  // resolved value once the Promise settles. An outer <Suspense> only recognizes
  // lazy()-style markers, so this is the canonical client-side "async function
  // component" path. Nothing visible renders during the await — use lazy() +
  // Suspense if you need a fallback.
  if (output instanceof Promise) {
    // Below a `<Suspense>` (at any depth), an async component suspends the
    // boundary until it settles — the same contract `lazy()` follows. Resolved
    // with the component's own scope as owner, so the NEAREST boundary answers.
    useContext(SuspenseBoundaryContext)?.register(output, scope)
    // The owner the resolved subtree mounts under: this scope if the setup
    // provided before its first await, the parent's otherwise. `null` once
    // unmounted: a promise that never settles must not keep the page it was on.
    // The same goes for `props` and `hooks`. (`vnode` itself is not captured:
    // that would keep it for every component with a hook, async or not.)
    let underOwners: ReturnType<typeof _captureOwners> | null = _captureOwners()
    let props: Props | null = vnode.props
    // `render` from the answer on: the body before it is the setup.
    let phase: 'setup' | 'render' = 'setup'
    const placeholder = document.createComment('async')
    parent.insertBefore(placeholder, anchor)
    let resolvedCleanup: Cleanup = noop
    let mountCleanups: Cleanup[] | null = null
    output
      .then((resolved) => {
        const owners = underOwners
        // The placeholder's LIVE parent, not the one captured at setup: while
        // another load keeps an enclosing `<Suspense>` pending, its content
        // (placeholder included) sits in an off-screen element.
        const liveParent = placeholder.parentNode
        if (owners === null || liveParent === null) return
        phase = 'render'
        // The resolved subtree mounts in a microtask, outside both the
        // owner and the batch every other mount runs in, so re-enter both:
        //  - the owner: this component's scope, so descendants'
        //    `useContext()` reach the ancestors' providers AND anything
        //    this component `provide()`d before its first await — the
        //    owner the synchronous path gives `mountChild` (#4377);
        //  - a batch: an effect-driven mount (`<Show>`, a route swap)
        //    already runs inside the effect flush, so what it notifies
        //    applies AFTER it finishes. Without one, a still-loading
        //    `lazy()` in the subtree registers with the enclosing
        //    `<Suspense>`, which moves its content off-screen
        //    SYNCHRONOUSLY — taking `placeholder` out of `liveParent` halfway
        //    through this mount (`insertBefore` NotFoundError, empty page).
        batch(() =>
          owners(() => {
            if (resolved != null) {
              resolvedCleanup = _call(_rootAt(liveParent), () =>
                mountOwned(resolved as VNodeChild, liveParent, placeholder),
              )
              // Unmounted while it was built: nobody else will end it.
              if (!underOwners) resolvedCleanup()
            }
            // Only now: `onMount` runs when the elements of the component exist.
            if (underOwners && hooks.mount) {
              mountCleanups = runMountHooks(hooks.mount, scope, componentName)
              // Unmounted by one of them.
              if (!underOwners) runUnmountHooks(mountCleanups, componentName)
            }
          }),
        )
      })
      .catch((error) => {
        if (underOwners) asyncFailed({ component: componentName, phase, error, props }, hooks, underOwners)
      })

    if (process.env.NODE_ENV !== 'production') {
      _mountingStack!.pop()
      // Registered like a sync component (the hydration walk registers async
      // components too). No element yet: its output mounts when the promise settles.
      registerComponent(compId!, componentName, null, devParentId!)
    }

    // Restore the parent owner NOW, as the synchronous path does once its
    // subtree is mounted: this component's siblings must not resolve context
    // through its scope. (Restoring it in the unmount closure instead left the
    // owner pointing here for the rest of the parent's mount, and clobbered
    // whatever owner was current when the component later unmounted.)
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    _closeOwnerFrame(ownerFrame)

    return () => {
      if (!underOwners) return
      if (process.env.NODE_ENV !== 'production') unregisterComponent(compId!)
      underOwners = null
      resolvedCleanup()
      placeholder.remove()
      scope.dispose()
      runUnmountHooks(hooks.unmount, componentName)
      runUnmountHooks(mountCleanups, componentName)
      props = hooks = null as never
    }
  }

  let subtreeCleanup: Cleanup = noop
  // A `<Suspense>` delimits its output so it can move it off-screen while a
  // descendant loads (see `attachSuspenseBoundary`).
  const suspenseAttach = suspenseAttachOf(vnode.type)
  const boundaryEnd = suspenseAttach !== undefined ? document.createComment('/suspense') : null
  const boundaryStart = boundaryEnd !== null ? document.createComment('suspense') : null
  if (boundaryEnd !== null) {
    parent.insertBefore(boundaryStart!, anchor)
    parent.insertBefore(boundaryEnd, anchor)
  }
  // Dev-only: remember where this component's output starts, so devtools
  // records the component's OWN first element rather than the parent's.
  const devEnd = process.env.NODE_ENV !== 'production' ? (boundaryEnd ?? anchor) : null
  const devBefore =
    process.env.NODE_ENV !== 'production' ? (devEnd ? devEnd.previousSibling : parent.lastChild) : null
  try {
    subtreeCleanup = output != null ? mountChild(output, parent, boundaryEnd ?? anchor) : noop
    if (boundaryEnd !== null) {
      const boundary = useContext(SuspenseBoundaryContext)
      if (boundary !== null) {
        const detach = suspenseAttach!(boundary, boundaryStart!, boundaryEnd, mountChild)
        const inner = subtreeCleanup
        subtreeCleanup = () => detach(inner)
      }
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') _mountingStack!.pop()
    _abortOwnerFrame(ownerFrame)
    scope.dispose()
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    const handled = propagateError(err, hooks) || dispatchToErrorBoundary(err)
    if (!handled) {
      reportFailure(componentName, 'render', err, vnode.props)
      logFailure(componentName, 'render', err)
    }

    return noop
  }
  _closeOwnerFrame(ownerFrame)

  if (process.env.NODE_ENV !== 'production') {
    _mountingStack!.pop()
    // The first element this component inserted: walk from just after
    // `devBefore` to the end marker. `parent.firstElementChild` (the old
    // read) is the FIRST SIBLING's element for every component but the
    // first, so highlight, the picker and the devtools inspector all
    // pointed at the wrong DOM.
    let firstEl: Element | null = null
    for (
      let n = devBefore ? devBefore.nextSibling : parent.firstChild;
      n !== null && n !== devEnd;
      n = n.nextSibling
    ) {
      if (n.nodeType === 1) {
        firstEl = n as Element
        break
      }
    }
    registerComponent(compId!, componentName, firstEl, devParentId!)
    _devInspectable(compId!, scope, mergedProps!)
  }

  // Fire onMount hooks inline — effects created inside are tracked by the scope.
  // Lazy-allocate mountCleanups only when an onMount callback returns a cleanup fn.
  let mountCleanups: Cleanup[] | null = null
  if (hooks.mount) mountCleanups = runMountHooks(hooks.mount, scope, componentName)

  // Subtree fully mounted (incl. onMount) — restore the parent owner so this
  // component's siblings resolve their own context, not this component's.
  setContextOwner(prevOwner)
  exitPendingOwner(prevPending, prevLate)

  if (hooks.unmount === null && mountCleanups === null) {
    // Nothing registered with the scope, it never became a context owner and
    // nobody was handed it: DROP it. The subtree's cleanup is the component's
    // whole unmount, with no scope and no closure retained (the common case
    // for a component whose bindings all live in its template).
    if (scope._isDroppable()) {
      return process.env.NODE_ENV !== 'production'
        ? () => {
            unregisterComponent(compId!)
            subtreeCleanup()
          }
        : subtreeCleanup
    }
    // No unmount work beyond the scope and the subtree: a closure that
    // captures only those two. The full closure below captures this
    // function's whole context (parent, owner, hooks, name, …), which then
    // lives as long as the component.
    return leanUnmount(scope, subtreeCleanup, compId)
  }

  return () => {
    if (process.env.NODE_ENV !== 'production') unregisterComponent(compId!)
    scope.dispose()
    subtreeCleanup()
    runUnmountHooks(hooks.unmount, componentName)
    runUnmountHooks(mountCleanups, componentName)
  }
}

/** A component failed: the app's error handlers get the error with the component's name and props. */
export function reportFailure(component: string, phase: 'setup' | 'render', error: unknown, props: unknown): void {
  reportError({ component, phase, error, timestamp: Date.now(), props: props as Record<string, unknown> })
}

/** The console text for a component that failed and whose error nobody took. */
export function logFailure(component: string, phase: 'setup' | 'render', error: unknown): void {
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the only trace of the failure in a production app without an error handler
  console.error(`[Pyreon] <${component}> threw during ${phase}:`, error)
}

/** An async component failed. Like a setup that throws: reported once, by name, whoever takes the error. */
export function asyncFailed(
  { component, phase, error, props }: { component: string; phase: 'setup' | 'render'; error: unknown; props: unknown },
  hooks: LifecycleHooks,
  owners: ReturnType<typeof _captureOwners>,
): void {
  reportFailure(component, phase, error, props)
  // Under the component's owner: the boundary is resolved through the owner
  // chain, and the promise answers outside it.
  const handled = propagateError(error, hooks) || owners(() => dispatchToErrorBoundary(error, true))
  if (!handled) logFailure(component, phase, error)
}

/** Run a component's `onMount` hooks in its scope. Gives back the cleanups they returned, or `null`. One that throws never stops the others. */
export function runMountHooks(fns: NonNullable<LifecycleHooks['mount']>, scope: EffectScope, componentName: string): Cleanup[] | null {
  let cleanups: Cleanup[] | null = null
  for (const fn of fns) {
    try {
      let cleanup: (() => void) | undefined
      scope.runInScope(() => {
        cleanup = fn() as (() => void) | undefined
      })
      if (cleanup) {
        if (cleanups === null) cleanups = []
        cleanups.push(cleanup)
      }
    } catch (err) {
      console.error(`[Pyreon] Error in onMount hook of <${componentName}>:`, err)
      reportError({ component: componentName, phase: 'mount', error: err, timestamp: Date.now() })
    }
  }

  return cleanups
}

/**
 * Run a component's USER teardown callbacks: its `onUnmount` hooks, or the
 * cleanups its `onMount` callbacks returned. One that throws is logged and
 * reported (`phase: 'unmount'`) and never stops the others or the teardown
 * around it. Shared by `mountComponent` and `hydrateComponent`: a hydrated
 * component ran them bare, so a throwing hook escaped the `<For>` row removal
 * that unmounted it ("Unhandled effect error") and left the rows on screen.
 */
export function runUnmountHooks(fns: (() => unknown)[] | null, componentName: string): void {
  if (fns === null) return
  for (const fn of fns) guardTeardown(fn, componentName, undefined)
}

/**
 * @internal Dev only: entering a component's pending-owner frame. A component
 * mounting while its PARENT is still pending (`prevPending`) makes any later
 * `provide()` in that parent late, so the parent's flag is set first; it is
 * then returned (for `exitPendingOwner`) and reset for the child.
 */
export function _devEnterLate(prevPending: EffectScope | null): boolean {
  const d = _devOwner!
  if (prevPending !== null) d.late = true
  const prevLate = d.late
  d.late = false

  return prevLate
}

/** @internal Dev only: the devtools id `_devNameScope` gave `scope`. */
export function _devScopeIdOf(scope: EffectScope): string {
  return _devScopeIds!.get(scope)!
}

/** Restore the pending-owner frame a component's mount entered with `_swapPendingOwner`. */
export function exitPendingOwner(prev: EffectScope | null, prevLate: boolean): void {
  _swapPendingOwner(prev)
  if (process.env.NODE_ENV !== 'production') _devOwner!.late = prevLate
}

/**
 * Dev only: the context owner a component's setup and render run under while
 * it has not provided. Production uses the parent's owner itself. Dev uses a
 * contextless ALIAS of it, which devtools maps to this component's id, so a
 * component that a boundary mounts later (a `<Show>` turning on, a `<For>`
 * row) still finds its real parent in the devtools tree. The alias is
 * transparent to context: reads walk `alias._parent` to the parent's owner,
 * and a write (a `provide()` that runs under a restored alias, in an effect
 * re-run) skips it (`_devMarkOwnerAlias` in `@pyreon/core`) — exactly where
 * production writes it.
 */
export function devSetupOwner(parentOwner: EffectScope | null, compId: string): EffectScope {
  const alias = effectScope()
  alias._parent = parentOwner
  // An alias is as alive as the owner it stands in for.
  if (parentOwner !== null) alias._isLive = () => parentOwner._isLive()
  _devMarkOwnerAlias(alias)
  _devScopeIds!.set(alias, compId)

  return alias
}

/** `mountComponent`'s unmount for a component with no hook cleanups — see the call site. */
function leanUnmount(scope: EffectScope, subtreeCleanup: Cleanup, compId: string | undefined): Cleanup {
  return () => {
    if (process.env.NODE_ENV !== 'production') unregisterComponent(compId!)
    scope.dispose()
    subtreeCleanup()
  }
}

/**
 * @internal Dev only — devtools bookkeeping for a component the HYDRATION walk
 * runs (`hydrateComponent`). It shares `_devScopeIds` with `mountComponent`, so
 * a hydrated component's parent, and the parent of a component mounted under a
 * hydrated one later (a `<Show>` turning on, a `<For>` row, a route change),
 * resolve through the one owner-chain map. Every caller sits behind
 * `process.env.NODE_ENV !== 'production'`, so production drops these with it.
 *
 * `_devNameScope` runs BEFORE the component's setup and children (a child
 * looks its parent up by scope); `_devRegisterScope` after its subtree;
 * `_devUnregisterScope` from its cleanup. The registry entry is the only
 * retained state, and `_devUnregisterScope` removes it.
 */
export function _devNameScope(scope: EffectScope, name: string): void {
  _devScopeIds!.set(scope, `${name}-${Math.random().toString(36).slice(2, 9)}`)
}

/** @internal Dev only — see {@link _devNameScope}. */
export function _devRegisterScope(
  scope: EffectScope,
  owner: EffectScope | null,
  name: string,
  el: Element | null,
): void {
  let parentId: string | undefined
  for (let o: EffectScope | null = owner; o !== null && parentId === undefined; o = o._parent) {
    parentId = _devScopeIds!.get(o)
  }
  registerComponent(_devScopeIds!.get(scope)!, name, el, parentId ?? null)
}

/** @internal Dev only — see {@link _devNameScope}. */
export function _devUnregisterScope(scope: EffectScope): void {
  const id = _devScopeIds!.get(scope)
  if (id !== undefined) unregisterComponent(id)
}

/**
 * @internal Dev only — the first element in `[from, end)`, the DOM range a
 * component claimed. `null` when the component rendered no element.
 */
export function _devFirstElementIn(from: Node | null, end: Node | null): Element | null {
  for (let n = from; n !== null && n !== end; n = n.nextSibling) {
    if (n.nodeType === 1) return n as Element
  }

  return null
}

// ─── Children ────────────────────────────────────────────────────────────────

/**
 * The text↔subtree SWAP CORE shared by `bindPolymorphicText` (the general
 * reactive-text path) and `_bindText`'s VNode upgrade (the single-signal
 * fast path in template.ts). ONE implementation so the two paths can never
 * drift (the attrSetter↔applyProp divergence lesson in anti-patterns).
 *
 * `apply(v)`: textish values write `text.data` in place; a non-text value
 * swaps the text node for a comment marker and mounts the subtree there
 * (untracked, with the SETUP-time context owner restored — same discipline
 * as mountReactive); a later textish value tears the subtree down and
 * restores the text node. `dispose()` tears down a mounted subtree + marker
 * (real remover into the live parent — never a noop; the text node itself
 * stays the caller's responsibility, matching the historical contract).
 */
export interface PolyTextCore {
  /**
   * `slot`: the updater that calls this, the owner of what is mounted here. Left
   * out, it is the binding that is running.
   */
  apply: (v: VNodeChild, slot?: () => void) => void
  dispose: Cleanup
  /** True while the core holds a mounted subtree (its `dispose` has work). */
  mounted: () => boolean
}

/**
 * Whether a poly text binding renders `v` as TEXT (in place) rather than as a
 * mounted subtree.
 */
export function isPolyTextish(v: unknown): boolean {
  // The shared child-text rule: a primitive, or an object that is not
  // structural (an array of primitives, a `Date`).
  return (typeof v !== 'object' && typeof v !== 'function') || !_isStructuralChild(v)
}

/**
 * The text write every poly text binding performs for a textish `v` — the ONE
 * implementation shared by the swap core and the lazy text-only phase of
 * `bindPolymorphicText` / `mountAccessorChild`, so the two cannot drift.
 * `written` is the value the binding last wrote, RAW (`null` before the first
 * write, which reads the node once so adopted SSR text that already matches
 * is left untouched). A number goes to the DOM unconverted (see
 * `text-value.ts`). Returns the new `written`.
 */
export function writePolyText(text: Text, v: VNodeChild, written: TextValue | null): TextValue {
  // An array of strings writes ONE text node holding their concatenation, the
  // characters SSR renders, so an adopted server text node is kept as-is.
  const next = textValue(v)
  if (written === null) {
    written = text.data
    // Dev: inside a compiled template's ADOPTION bind this is server
    // text; report the first write if it changes it (#4419). The h()
    // walk reports before it binds and never runs inside that window.
    if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind)
      reportFirstText(text, v, next, 'reactive')
  }
  if (textChanged(next, written)) text.data = next as string

  return next
}

export function createPolyTextCore(
  text: Text,
  parentAtSetup: Node,
  ownerAtSetup: ReturnType<typeof getContextOwner>,
): PolyTextCore {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.polyTextCore')
  let marker: Comment | null = null
  let mode: 'text' | 'sub' = 'text'
  let subCleanup: Cleanup = noop
  // The value this core last wrote to `text`, raw. Comparing against it instead
  // of reading `text.data` back saves a DOM read per update; `null` until the
  // first text write, which reads the node once (an adopted SSR node whose
  // text already matches is left untouched).
  let written: TextValue | null = null
  // Bumped by every `apply`. A subtree mount can synchronously re-run the
  // binding that called `apply` (a ref or a nested boundary writing a signal
  // the accessor read), so a NESTED `apply` can land while this one's mount is
  // still on the stack. The outer call must then discard what it mounted:
  // the nested call owns the binding now, and keeping both left the outer
  // subtree on screen with no cleanup pointing at it.
  let applyGen = 0

  const core: PolyTextCore = {
    apply(v: VNodeChild, slot?: () => void): void {
      const myGen = ++applyGen
      if (isPolyTextish(v)) {
        if (mode === 'sub') {
          runUntracked(subCleanup)
          subCleanup = noop
          // Restore the text node at the marker's LIVE position.
          const p = marker!.parentNode ?? parentAtSetup
          p.insertBefore(text, marker)
          marker!.parentNode?.removeChild(marker!)
          mode = 'text'
        }
        written = writePolyText(text, v, written)

        return
      }
      // Non-text value — mount it as a subtree at this binding's position.
      if (mode === 'text') {
        // Without a name: it goes when the value is text again (see `rowEnd` in nodes.ts).
        if (!marker) marker = document.createComment('')
        // Live parent at swap time (the frag-then-move discipline — see the
        // mountReactive stale-parent bug class in anti-patterns).
        const p = text.parentNode ?? parentAtSetup
        p.insertBefore(marker, text)
        p.removeChild(text)
        mode = 'sub'
      } else {
        // Cleared BEFORE running, so a nested `apply` during the mount below
        // cannot run the same cleanup a second time.
        const previous = subCleanup
        subCleanup = noop
        runUntracked(previous)
      }
      const liveParent = marker!.parentNode ?? parentAtSetup
      // `mountOwned`: this mount can run at SETUP time (a signal that ALREADY
      // holds a VNode at bind time, inside a `_tpl` bind under mountChildren's
      // depth>0 window), and the subtree is torn down INDIVIDUALLY on the next
      // textish flip, so its cleanups must be REAL removers.
      const mark = _of.l.length
      const mounted = _ownContent(slot ? _directRunner(slot) : _t.e, () =>
        // A swap is rare: ask the DOM, so that no text binding keeps the parent for it.
        _inParent(_rootAt(liveParent), runUntracked, () =>
          runWithContextOwner(ownerAtSetup, () => mountOwned(v as VNodeChild, liveParent, marker)),
        ),
      )
      if (myGen !== applyGen) {
        runUntracked(mounted)
        return
      }
      subCleanup = mounted
      // The frame gets the end of what the slot shows THEN, not of this content: a later write in the same setup
      // replaces and ends it, and a throw after that must not end it again.
      _ownEnd(mark, core.dispose)
    },
    dispose(): void {
      // Content that is still being built sees that the slot is gone, and ends.
      applyGen++
      if (mode === 'sub') {
        const end = subCleanup
        subCleanup = noop
        end()
        marker?.parentNode?.removeChild(marker)
      }
    },
    mounted: () => mode === 'sub',
  }

  return core
}

/**
 * Reactive TEXT binding that can UPGRADE to a subtree mount (and back).
 *
 * The dominant case — an accessor that only ever yields strings/numbers —
 * pays exactly the historical fast path: one text node, `data` updated
 * in-place. But a reactive child's type is not stable: the idiomatic
 * `{() => loading() ? 'Loading…' : <Table/>}` starts text-ish and later
 * yields a VNode. On the first non-text value the binding swaps the text
 * node for a comment marker and mounts the subtree there (see
 * `createPolyTextCore` for the swap semantics). Shared by mountChild's
 * fast path AND the hydration adoption paths (which bind an SSR-adopted
 * text node the same way).
 */
export function bindPolymorphicText(
  child: () => VNodeChild,
  text: Text,
  parentAtSetup: Node,
): Cleanup {
  // A parked slot placeholder (#4385): adopt the server content instead.
  if (_parkedPending > 0) {
    const adopted = _adoptParkedText(text, child)
    if (adopted !== null) return adopted
  }
  // The swap core is built LAZILY, on the first non-text value. Almost every
  // text binding only ever sees text, and an eager core (an object with three
  // closures over an 8-slot context, ~150 B) was retained by every one of them
  // for the binding's lifetime. Until then the effect writes the text itself
  // through the same `writePolyText` the core uses.
  const ownerAtSetup = getContextOwner()
  let core: PolyTextCore | null = null
  let written: TextValue | null = null
  const mark = _of.l.length
  const into = _at(parentAtSetup)
  const dispose = _renderBind(() => {
    if (process.env.NODE_ENV !== 'production') _noteReads()
    const v = _call(into, child)
    if (core === null) {
      if (isPolyTextish(v)) {
        written = writePolyText(text, v, written)
        return
      }
      core = createPolyTextCore(text, parentAtSetup, ownerAtSetup)
      if (process.env.NODE_ENV !== 'production' && _adoptingCompiledBind && written === null) {
        reportFirstContent(text, () => (core as PolyTextCore).apply(v))

        return
      }
    }
    core.apply(v)
  })
  // Dev: a text binding at its caller (the compiled template, for the emitted
  // `bindPolymorphicText(() => expr, text, el)`).
  if (process.env.NODE_ENV !== 'production')
    _rdLabelBinding(dispose, 'text', text, undefined, 1)
  // Dead binding whose value was text: nothing re-runs it and no core exists,
  // so there is nothing to tear down. A first value that mounted a subtree
  // keeps the core's disposer (it removes that subtree).
  if (dispose === _noopDispose && (core === null || !(core as PolyTextCore).mounted())) return _noopDispose

  return _ownEnd(mark, () => {
    dispose()
    if (core !== null) core.dispose()
  })
}

/**
 * A value that says nothing yet about what an accessor child will hold: an
 * empty array or nullish. The dispatcher's choice of machinery (keyed
 * reconciler, general reactive mount, text) is fixed for the binding's life, so
 * it is not made on such a value — `{() => rows().map((r) => <li key={r.id}/>)}`
 * whose data arrives after mount used to be pinned to the general path by its
 * first `[]`, and every later update re-created every row. The dispatcher waits
 * (see `mountAccessorChild`) until the accessor yields something to classify.
 * Hydration applies the same rule (`hydrate.ts`).
 */
export function isUndecidedChild(value: unknown): boolean {
  return value == null || (Array.isArray(value) && value.length === 0)
}

/**
 * Build the effect()-grade machinery a STRUCTURAL accessor value hands off to:
 * the keyed reconciler for a keyed array, `mountReactive` otherwise.
 * Constructed UNTRACKED (the machinery was historically built outside any
 * tracking frame; its own effect establishes the real subscriptions) at depth
 * 0 (reactive-boundary child cleanups must be real removers). `first` carries
 * the value the dispatcher already computed and the reads it made, so the
 * machinery does not evaluate the accessor again.
 */
function handOffStructural(
  child: () => VNodeChild | VNodeChild[],
  v: unknown,
  run: RunCapture,
  parent: Node,
  anchor: Node | null,
): Cleanup {
  // The sources that call just read are handed to the machinery with the value, so
  // it does not evaluate the accessor again. Also when a later run decides.
  const first = { value: v as VNodeChild, reads: _frameReads() ?? [], run }
  const prevDepth = _elementDepth
  _elementDepth = 0
  try {
    return runUntracked(() =>
      isKeyedArray(v)
        ? mountKeyedList(
            child as () => VNode[],
            parent,
            anchor,
            mountOwned,
            first as FirstRun<VNode[]>,
          )
        : // Every later run of the machinery mounts through `mountOwned` too, at
          // depth 0 whatever is mounting around it: this depth window covers only
          // this first run.
          mountReactive(child as () => VNodeChild, parent, anchor, mountOwned, first),
    )
  } finally {
    _elementDepth = prevDepth
  }
}

/**
 * Mount a reactive accessor child with a SINGLE accessor invocation for the
 * dominant textish shape.
 *
 * Historically `mountChild` ran every function child TWICE at mount: an
 * untracked classification sample (keyed array / textish / general), then the
 * chosen machinery's own tracked first run re-invoked the accessor — user
 * code — a second time (~12k invocations for 6k reactive cells in the table
 * bench). The sample's VALUE could never be reused by the tracked run: the
 * tracked run's invocation is what ESTABLISHES the subscriptions, so skipping
 * it would leave the binding subscribed to nothing. The fix inverts the order
 * instead — classification happens INSIDE the tracked first run of the
 * binding's effect, so the classification call IS the subscription-
 * establishing call:
 *
 * - TEXTISH initial (string/number/boolean — the per-cell/per-label shape):
 *   this renderEffect IS the binding — exactly `bindPolymorphicText`'s shape
 *   (same renderEffect discipline: re-run errors propagate, no onUpdate
 *   notify; same swap core; same context-owner capture) → ONE invocation at
 *   mount, and the reads performed by the classification call are byte-for-
 *   byte the reads the old machinery's first run tracked.
 * - KEYED-ARRAY / GENERAL initial: hand off to mountKeyedList /
 *   mountReactive UNCHANGED — they own effect()-grade semantics
 *   (ErrorBoundary routing, onUpdate notify, inner-effect/onCleanup
 *   windows) that a renderEffect-flavored dispatcher cannot replicate — then
 *   dispose this dispatcher so its first-run subscriptions are dropped. The classified VALUE and the sources
 *   its call read are handed over as a `FirstRun`, so the machinery's first
 *   run mounts that value and replays those reads instead of calling the
 *   accessor again: ONE invocation at mount on every branch (a `.map` maps
 *   once, a compat component body runs once).
 *
 * Classification stays PINNED at the first run's value, exactly as the old
 * untracked sample pinned it — a textish-first accessor that later yields a
 * VNode upgrades via the poly core (never re-classifies to the keyed
 * reconciler), byte-identical to the previous behavior.
 */
function mountAccessorChild(
  child: () => VNodeChild | VNodeChild[],
  parent: Node,
  anchor: Node | null,
): Cleanup {
  const depthAtEntry = _elementDepth
  const ownerAtSetup = getContextOwner()
  const foreign = _at(parent)
  // Built lazily, on the first non-text value (see `bindPolymorphicText`).
  let core: PolyTextCore | null = null
  let text: Text | null = null
  let written: TextValue | null = null
  let handoff: Cleanup | null = null
  // Holds the slot's position while the value is UNDECIDED (`isUndecidedChild`):
  // nothing is mounted, the dispatcher stays subscribed, and each re-run
  // classifies again until a value says what the slot holds. Removed once the
  // binding is chosen. Null for the dominant slot, decided on its first run.
  let placeholder: Comment | null = null
  // Set the moment the first run classifies the value as structural, BEFORE the
  // machinery below is built. Building it mounts the value, and that mount can
  // write a signal this dispatcher read on its first run (a ref recording
  // state, `<Show>` over a transition stage), which re-runs this dispatcher
  // synchronously, before `handoff` is assigned and before `disposeEffect()`
  // below drops the subscription. The machinery's own effect already tracks
  // the same reads and handles the change; a dispatcher re-run here built a
  // SECOND binding and mounted the content twice.
  let structural = false
  const classify = (): void => {
    if (structural) return
    if (text !== null) {
      // Classified textish on the first run: write text until a non-text value
      // arrives, then hand every later value to the swap core.
      const v = _call(foreign, child as () => VNodeChild)
      if (core === null) {
        if (isPolyTextish(v)) {
          written = writePolyText(text, v, written)
          return
        }
        // The text's LIVE parent: a late-decided slot mounts where its placeholder stood (#4736).
        core = createPolyTextCore(text, text.parentNode ?? parent, ownerAtSetup)
      }
      core.apply(v)

      return
    }
    // First (tracked) run — classify once. A throwing accessor ends the binding
    // (`_renderBind` drops what it read, and does not run it again when it had asked
    // for that) and the error leaves `mountChild` synchronously.
    // The first call runs inside an effect-shaped window (inner effects and
    // `onCleanup`), and what it registers is released into whichever frame
    // ends up owning the binding — here for text, the structural machinery's
    // first run otherwise — so a single call registers exactly where it did
    // when the machinery made its own call.
    const run: RunCapture = { inner: null, cleanups: null }
    // Re-run while undecided: mount where the placeholder holds the slot, in its
    // LIVE parent, and let errors propagate as any re-run's do.
    const at: Node | null = placeholder ?? anchor
    const into: Node = placeholder?.parentNode ?? parent
    const prevInto = _enter(foreign && into)
    try {
      const v = _captureRun(child, run)
      // Text fast path: reactive string/number/boolean — update text.data in
      // place. POLYMORPHIC: the accessor may later return a VNode
      // (`() => loading() ? 'Loading…' : <Table/>`), so the binding upgrades
      // to a full subtree mount on the first non-text value (and back). An
      // unconditional `text.data = String(v)` rendered "[object Object]" for
      // the VNode arm. A number goes to the DOM unconverted (`text-value.ts`).
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        written = textValue(v)
        text = into.insertBefore(document.createTextNode(written as string), at)
        _releaseRun(run)
        dropPlaceholder()

        return
      }
      // `child` wrote what it had read: the run that follows has the value that counts.
      const isOutdated = _isAsked()
      if (isOutdated || isUndecidedChild(v)) {
        if (isOutdated) _dropRun(run)
        else _releaseRun(run)
        placeholder ??= parent.insertBefore(document.createComment(''), anchor)

        return
      }
      structural = true
      // Structural shape — hand off to the effect()-grade machinery.
      handoff = handOffStructural(child, v, run, into, at)
      // Unmounted while a later run built it (the placeholder is gone): nobody else will end it.
      if (at !== anchor && !placeholder) handoff()
      dropPlaceholder()
    } catch (err) {
      // Whatever the throwing call registered goes where it always went.
      _releaseRun(run)
      throw err
    } finally {
      _enter(prevInto)
    }
  }
  let disposeEffect: () => void
  try {
    disposeEffect = _renderBind(classify)
  } catch (err) {
    // The run that the first one asked for threw. Nothing of the slot stays.
    dropPlaceholder()
    ;(core as PolyTextCore | null)?.dispose()
    ;(text as Text | null)?.remove()
    throw err
  }
  function dropPlaceholder(): void {
    placeholder?.parentNode?.removeChild(placeholder)
    placeholder = null
  }
  if (placeholder !== null) {
    // Undecided at mount: the dispatcher stays live and owns whatever it hands
    // off to later. After a late hand-off its next run reads nothing
    // (`structural`), which drops its subscriptions.
    return () => {
      disposeEffect()
      ;(handoff as Cleanup | null)?.()
      core?.dispose()
      if (text !== null) text.parentNode?.removeChild(text)
      dropPlaceholder()
    }
  }
  if (handoff !== null) {
    // Drop the dispatcher's first-run subscriptions — the machinery's own
    // effect owns the binding from here. Dev: and its graph node — the
    // machinery's effect is the binding's node.
    if (process.env.NODE_ENV !== 'production') _rdDropBinding(disposeEffect)
    disposeEffect()
    return handoff
  }
  // Dev: this dispatcher is a text binding; its creation site is this file.
  if (process.env.NODE_ENV !== 'production') _rdLabelBinding(disposeEffect, 'text', text, undefined, null)
  // Textish — this dispatcher IS the binding (bindPolymorphicText's shape).
  if (depthAtEntry > 0) {
    // Dead (tracked nothing): no core exists and none can be built, and the
    // text node leaves with its parent element.
    if (disposeEffect === _noopDispose) return noop
    return () => {
      disposeEffect()
      core?.dispose()
    }
  }

  return () => {
    disposeEffect()
    core?.dispose()
    if (text !== null) detachNode(text)
  }
}

function mountFragment(vnode: VNode & Partial<LiveFragment>, parent: Node, anchor: Node | null): Cleanup {
  return vnode._mount ? vnode._mount(parent, anchor) : mountChildren(vnode.children ?? [], parent, anchor)
}

function mountChildren(children: VNodeChild[], parent: Node, anchor: Node | null): Cleanup {
  if (children.length === 0) return noop

  // 1-child fast path
  if (children.length === 1) {
    const c = children[0] as VNodeChild
    if (c !== undefined) {
      // `textContent =` REPLACES the parent's entire child list — valid only when
      // the parent is EMPTY (the dominant fresh-element case). mountChildren is
      // ALSO the Fragment mount path, where the parent is a live element that may
      // already hold earlier siblings: a Fragment whose sole child is text used
      // to WIPE them (`<i>{'head'}<>{'X'}</></i>` rendered just "X").
      if (
        anchor === null &&
        (typeof c === 'string' || typeof c === 'number') &&
        parent.firstChild === null
      ) {
        // A number is handed to the DOM unconverted (see the primitive branch
        // of `mountChild`, and `_replaceText` in template.ts).
        ;(parent as HTMLElement).textContent = c as string
        return noop
      }

      return mountChild(c, parent, anchor)
    }
  }

  // 2-child fast path — avoids .map() allocation (covers <tr><td/><td/></tr>)
  if (children.length === 2) {
    const c0 = children[0] as VNodeChild
    const c1 = children[1] as VNodeChild
    if (c0 !== undefined && c1 !== undefined) {
      const d0 = mountChild(c0, parent, anchor)
      const d1 = mountChild(c1, parent, anchor)
      if (d0 === noop && d1 === noop) return noop
      if (d0 === noop) return d1
      if (d1 === noop) return d0

      return () => {
        d0()
        d1()
      }
    }
  }

  // 3+ children: collect ONLY real (non-noop) cleanups — inline-first, promote to
  // an array on the 2nd. A fully-static multi-child element returns the shared
  // `noop` with NO array and NO wrapper closure (the common `<ul><li/>…</ul>`
  // shape). Mirrors the 2-child path and avoids `.map`'s per-call closure.
  let only: Cleanup | null = null
  let rest: Cleanup[] | null = null
  for (let i = 0; i < children.length; i++) {
    const d = mountChild(children[i] as VNodeChild, parent, anchor)
    if (d === noop) continue
    if (only === null) only = d
    else if (rest === null) rest = [only, d]
    else rest.push(d)
  }
  if (rest !== null) {
    const all = rest
    return () => {
      for (const fn of all) fn()
    }
  }

  return only ?? noop
}

// ─── Keyed array detection ────────────────────────────────────────────────────

/** Returns true if value is a non-empty array of VNodes / NativeItems that all carry keys. */
function isKeyedArray(value: unknown): value is VNode[] {
  if (!Array.isArray(value) || value.length === 0) return false
  return value.every((v) => _isVNodeLike(v) && v.key != null)
}
