import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { nativeCompat, onMount, provide, useContext } from '@pyreon/core'
import { _countServerPart, _islandAlone, _notCounted, _placeCount, _showsChildren } from '@pyreon/core/internal'
import { effect, isClient, onScopeDispose } from '@pyreon/reactivity'
import { _currentScope } from '@pyreon/reactivity/internal'
import type { HeadContextValue } from './context'
import { createHeadContext, HEAD_ATTR, HeadContext } from './context'

export interface HeadProviderProps extends Props {
  context?: HeadContextValue | undefined
  children?: VNodeChild
}

/**
 * Collect the `useHead()` calls below the calling component: the function form of `<HeadProvider>`. Without `context` the
 * one already in scope is used, else a new one; it is returned.
 */
export function provideHead(context?: HeadContextValue): HeadContextValue {
  // `useContext(HeadContext)` returns `null` when no outer provider exists
  // (the context's defaultValue). The `??` chain therefore resolves to:
  //   explicit context  →  inherited outer ctx  →  fresh ctx
  // and `provide()` re-pushes the same ctx for the subtree (harmless: the
  // descendant `useContext` walk finds it identically via either frame).
  const given = context ?? useContext(HeadContext)
  // Opened again after it was closed: it comes after the heads that are there.
  if (context?.empty?.()) context.since = undefined
  const ctx = given ?? createHeadContext()
  ctx.island ??= _islandAlone()
  provide(HeadContext, ctx)

  // Over tags of the server nothing is written before the whole page has registered: until
  // then a tag of a later component looks stale, is removed and written again, and an
  // inline script runs twice.
  // pyreon-lint-disable-next-line pyreon/no-dom-in-setup -- in the browser only, and the tags are there before the app starts
  if (!given && isClient && _currentScope() && document.querySelector(`[${HEAD_ATTR}]`)) {
    ctx.waits = true
    // Another head of the page may write first: it leaves the tags of this one.
    _countServerPart(1)
    onMount(() => {
      const write = ctx.waits
      ctx.waits = undefined
      // An effect: a `titleTemplate` may read a signal, and only the write calls it.
      // Without a write nobody called `useHead`, and the tags of the server stay.
      // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- it writes the head of the page, which only exists in the browser
      if (typeof write === 'function') effect(write)
      _countServerPart(-1)
    })
    // A child that throws: then the provider never mounts.
    onScopeDispose(() => {
      if (!ctx.waits) return
      ctx.waits = undefined
      _countServerPart(-1)
    })
  }

  return ctx
}

/**
 * Provides a HeadContextValue to all descendant components.
 * Wrap your app root with this to enable useHead() throughout the tree.
 *
 * Resolution order (first non-null wins):
 * 1. `props.context` — explicit context (documented SSR pattern).
 * 2. An outer `HeadContext` already in scope — inherited transparently.
 *    This is what makes `renderWithHead(h(HeadProvider, null, h(App)))`
 *    work without manual context plumbing: `renderWithHead` pushes its
 *    own `HeadContext` onto the per-request stack, and a nested
 *    `HeadProvider` (e.g. one zero's `App` renders unconditionally)
 *    inherits it instead of silently shadowing it with a fresh,
 *    write-only registry.
 * 3. A freshly-created `HeadContext` — root-level fallback (pure CSR).
 *
 * The inheritance step is load-bearing for any consumer wrapping
 * `<HeadProvider>` inside `renderWithHead()` (the documented JSDoc
 * pattern below) AND for the SSG / runtime-SSR pipeline in `@pyreon/zero`,
 * whose `createApp` always mounts `h(HeadProvider, null, …)` with no
 * `context` prop. Without inheritance, all `useHead()` calls in the
 * subtree wrote tags into the inner ctx while `renderWithHead` resolved
 * the outer ctx — producing an empty `<head>` for the whole app.
 *
 * Apps that genuinely need an isolated registry (e.g. iframe / micro-
 * frontend boundaries) can still opt out by passing
 * `context={createHeadContext()}` explicitly — `props.context` always wins.
 *
 * @example
 * // Auto-create context (root of a CSR app):
 * <HeadProvider><App /></HeadProvider>
 *
 * // Explicit context (e.g. for SSR):
 * const headCtx = createHeadContext()
 * mount(h(HeadProvider, { context: headCtx }, h(App, null)), root)
 *
 * // Composes with `renderWithHead` out of the box — no plumbing needed:
 * const { html, head } = await renderWithHead(h(HeadProvider, null, h(App, null)))
 */
const HeadProvider: ComponentFn<HeadProviderProps> = (props) => {
  provideHead(props.context)

  return props.children
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// HeadProvider's provide(HeadContext, ...) call runs inside Pyreon's setup
// frame, not the compat wrapper's runUntracked accessor.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
// Not counted: an entry for the browser may have it where the server has none.
const _HeadProvider = /* @__PURE__ */ _showsChildren(
  /* @__PURE__ */ _placeCount(/* @__PURE__ */ nativeCompat(HeadProvider), _notCounted),
)

export { _HeadProvider as HeadProvider }