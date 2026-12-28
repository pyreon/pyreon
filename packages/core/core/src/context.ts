/**
 * Provide / inject — like React context or Vue provide/inject.
 *
 * Values flow down the component tree without prop-drilling.
 *
 * **Client: owner-based.** A mounted component's `EffectScope` becomes a
 * context OWNER on its first `provide()` (lazily — a component that provides
 * nothing never is one), linked to the nearest providing ancestor, so the owner
 * chain mirrors the tree of PROVIDERS. `provide()` writes onto the current owner;
 * `useContext()` walks the owner chain. Context dies with the scope on unmount —
 * there is no global stack to grow, no frame to orphan, and deferred boundaries
 * (`<Show>`, `<For>`) just capture the owner reference and restore it when they
 * mount children later. This replaced a global mutable stack whose
 * snapshot/restore/dedup/identity-removal machinery existed only to fake
 * tree-position across deferred mounts.
 *
 * **SSR: stack-based.** `renderToString` is a synchronous top-down walk with no
 * `EffectScope`, so there is no owner. The request-scoped stack (isolated per
 * request via `@pyreon/runtime-server`'s AsyncLocalStorage provider) is the
 * correct, band-aid-free model there: `provide()` pushes a frame and the server
 * renderer pops it by length (`trimContextStack`) when the subtree finishes.
 * `useContext()` falls back to the stack whenever no owner is active. The one
 * owner a server render has is a computed's: the renderer builds it from the
 * frames at the computed's creation place (runtime-server's `frame-owner.ts`),
 * so the computed resolves the same provider as in the browser.
 */

import {
  type EffectScope,
  getContextOwner,
  runWithContextOwner,
  setSnapshotCapture,
} from '@pyreon/reactivity'
import { _claimContextOwner } from '@pyreon/reactivity/internal'

export interface Context<T> {
  readonly id: symbol
  readonly defaultValue: T
}

/** Branded marker for reactive contexts — distinguishes from regular Context at type level. */
declare const REACTIVE_BRAND: unique symbol

/**
 * A context whose value is a reactive accessor `() => T`.
 *
 * When you `useContext(reactiveCtx)`, TypeScript returns `() => T` —
 * you MUST call the accessor to read the value. This prevents the
 * destructuring trap that breaks reactivity with getter-based objects.
 *
 * @example
 * const ModeCtx = createReactiveContext<'light' | 'dark'>('light')
 * // Provider: provide(ModeCtx, () => modeSignal())
 * // Consumer: const getMode = useContext(ModeCtx); getMode() // 'light'
 */
export interface ReactiveContext<T> extends Context<() => T> {
  readonly [REACTIVE_BRAND]: T
}

/**
 * Create a context for prop-drilling-free value sharing down the component tree.
 *
 * **⚠ FOOTGUN: Don't destructure getter-backed values from the context.**
 *
 * Many Pyreon ecosystem libraries (rocketstyle, ui-core, theme providers,
 * custom providers built with `signal` + plain objects) pass context values
 * whose properties are GETTERS — `ctx.searchValue` fires the getter and
 * returns the live signal value. Destructuring (`const { searchValue } = ctx`)
 * calls the getter ONCE and freezes the resolved value into a plain variable
 * — the binding is no longer reactive, and downstream reads see stale data.
 *
 * **Wrong (freezes the value):**
 * ```ts
 * const { searchValue } = useContext(SearchCtx)
 * return <div>{searchValue}</div>  // never updates
 * ```
 *
 * **Right (keep the reference, access lazily):**
 * ```ts
 * const ctx = useContext(SearchCtx)
 * return <div>{ctx.searchValue}</div>  // re-reads the getter on each render
 * ```
 *
 * **Better — use `createReactiveContext`** when the value is meant to change.
 * It returns `() => T`, forcing consumers to call the accessor and making
 * the destructure trap structurally impossible.
 */
export function createContext<T>(defaultValue: T): Context<T> {
  return { id: Symbol('PyreonContext'), defaultValue }
}

/**
 * Create a reactive context. Consumers get `() => T` and must call it.
 * This is the safe pattern for values that change over time (mode, locale, etc.).
 */
export function createReactiveContext<T>(defaultValue: T): ReactiveContext<T> {
  return createContext<() => T>(() => defaultValue) as ReactiveContext<T>
}

// ─── SSR request-scoped stack ────────────────────────────────────────────────
// Used ONLY when no client owner is active (i.e. during `renderToString`). On
// Node with concurrent requests, @pyreon/runtime-server swaps in an
// AsyncLocalStorage-backed stack via `setContextStackProvider()` so each request
// is isolated. In the browser this array is never written.
const _contextStack: Map<symbol, unknown>[] = []
let _contextProvider: () => Map<symbol, unknown>[] = () => _contextStack

/**
 * Override the context stack provider. Called by @pyreon/runtime-server to
 * inject an AsyncLocalStorage-backed stack that isolates concurrent SSR requests.
 *
 * @internal
 */
export function setContextStackProvider(fn: () => Map<symbol, unknown>[]): void {
  _contextProvider = fn
}

function getStack(): Map<symbol, unknown>[] {
  return _contextProvider()
}

/** Push a frame onto the SSR context stack. */
export function pushContext(values: Map<symbol, unknown>): void {
  getStack().push(values)
}

/** Pop the last frame from the SSR context stack. */
export function popContext(): void {
  const stack = getStack()
  if (stack.length === 0) return
  stack.pop()
}

/**
 * Current SSR stack length — used by the server renderer as a trim marker.
 *
 * @internal
 */
export function getContextStackLength(): number {
  return getStack().length
}

/**
 * Remove a specific frame from the stack by reference identity (LIFO match).
 * Retained for direct stack consumers — the `*-compat` layers run their own
 * stack-based provide/inject independent of Pyreon's owner-based context.
 *
 * @internal
 */
export function removeContextFrame(frame: Map<symbol, unknown>): void {
  const stack = getStack()
  const idx = stack.lastIndexOf(frame)
  if (idx !== -1) stack.splice(idx, 1)
}

/**
 * Read the nearest provided value for a context.
 * Falls back to `context.defaultValue` if none found.
 *
 * For ReactiveContext<T>, returns `() => T` — you MUST call the accessor.
 * For regular Context<T>, returns `T` directly.
 */
export function useContext<T>(context: ReactiveContext<T>): () => T
export function useContext<T>(context: Context<T>): T
export function useContext<T>(context: Context<T>): T {
  // Client: walk the owner chain (mirrors the component tree) FIRST.
  const owner = getContextOwner()
  if (owner !== null) {
    const r = owner.lookupContext(context.id)
    if (r.found) return r.value as T
    // Not in the owner chain — fall through to the stack. Direct stack
    // consumers (the `*-compat` layers run their own stack-based provide via
    // `pushContext`) still resolve through `useContext`.
  }
  // SSR (no owner) AND the client stack-fallback: walk the request-scoped /
  // compat stack top-down.
  const stack = getStack()
  for (let i = stack.length - 1; i >= 0; i--) {
    const frame = stack[i]
    if (frame?.has(context.id)) {
      return frame.get(context.id) as T
    }
  }

  return context.defaultValue
}

// Dev only: contextless owner ALIASES (runtime-dom's `devSetupOwner`). An
// alias stands in for the parent's owner while a non-providing component sets
// up and renders, so devtools can map the component back to its id; reads walk
// through it (`alias._parent`) and writes skip it (`providingOwner`), so dev
// resolves exactly what production does.
const _devAliases: WeakSet<EffectScope> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

/** @internal Dev only: register a contextless owner alias (see `_devAliases`). */
export function _devMarkOwnerAlias(alias: EffectScope): void {
  _devAliases!.add(alias)
}

/**
 * The owner a `provide()` / `withContext()` writes onto: the current
 * component's scope, which becomes the context owner on its first provide
 * (see the lazy-owner note in @pyreon/reactivity's scope.ts). Dev warns on a
 * LATE claim and writes past an owner alias, onto the owner production uses.
 */
function providingOwner(api: string): EffectScope | null {
  const claim = _claimContextOwner()
  let owner = getContextOwner()
  if (process.env.NODE_ENV !== 'production') {
    if (claim === 2) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] ${api}() ran after this component had already mounted children (late in the setup body, ` +
          'after a child component, or in onMount). Those children resolve context through the ' +
          "parent's owner and will not see this value. Call it before the component builds or returns its children.",
      )
    }
    while (owner !== null && _devAliases!.has(owner)) owner = owner._parent
  }

  return owner
}

/**
 * Provide a context value for the current component's subtree.
 * Must be called during component setup (like onMount/onUnmount).
 * Automatically scoped to the component — no manual cleanup.
 *
 * Pyreon does NOT ship a `<Context.Provider>` JSX shim; call `provide()` inside
 * a Provider component's setup instead. Two semantic differences from React:
 *
 * 1. **Setup runs once.** Components don't re-run on prop changes, so
 *    `provide(ctx, props.value)` captures the value at mount. For reactive
 *    values, use `createReactiveContext` + pass an accessor:
 *    `provide(ReactiveCtx, () => signal())`.
 * 2. **No JSX shim is intentional** — the explicit `provide()` call makes the
 *    setup-time semantics visible.
 *
 * Call it BEFORE the component builds or returns its children. A component
 * becomes its children's context owner on its first `provide()`; a child
 * mounted before that (a child component built earlier in the body, or
 * anything when `provide()` runs in `onMount`) already chained to the parent's
 * owner and will not see the value. Dev mode warns on such a late call.
 *
 * @example
 * const ThemeProvider = ({ children }: { children: VNodeChild }) => {
 *   provide(ThemeContext, { color: "blue" })
 *   return children
 * }
 */
export function provide<T>(context: Context<T>, value: T): void {
  const owner = providingOwner('provide')
  if (owner !== null) {
    // Client: store on the component's owner scope. No cleanup needed — the
    // context dies when the scope is disposed at unmount.
    owner.provideContext(context.id, value)
    return
  }
  // SSR (no owner): push onto the request-scoped stack. The server renderer
  // pops it by length when the subtree finishes; SSR never fires onUnmount.
  pushContext(new Map([[context.id, value]]))
}

/**
 * Provide a value for `context` during `fn()`.
 * Used by the renderer when it encounters a `<Provider>` component.
 */
export function withContext<T>(context: Context<T>, value: T, fn: () => void): void {
  const owner = providingOwner('withContext')
  if (owner !== null) {
    owner.provideContext(context.id, value)
    fn()
    return
  }
  pushContext(new Map([[context.id, value]]))
  try {
    fn()
  } finally {
    popContext()
  }
}

// ─── Reactivity-layer DI: install owner capture/restore for effects ──────────
//
// `_bind` / `renderEffect` / `effect` capture the active context owner at setup
// and restore it on every re-run, so a signal-driven re-run resolves
// `useContext()` through the owner chain it was created in rather than whatever
// owner happens to be active when the scheduler fires.
setSnapshotCapture({
  capture: () => getContextOwner(),
  // `restore` runs only when `capture` returned a non-null owner — i.e. the
  // effect was created inside a mounted component scope. A bare node-side
  // effect has no active owner, so this arm is exercised under a renderer
  // (covered by @pyreon/runtime-dom's context re-run tests).
  /* v8 ignore next 2 */
  restore: <T>(owner: unknown, fn: () => T): T =>
    runWithContextOwner(owner as EffectScope | null, fn),
})
