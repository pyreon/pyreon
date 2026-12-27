import type { Props, VNodeChild } from '@pyreon/core'
import { createRef, h, nativeCompat, onMount } from '@pyreon/core'
import { _keepErrorsIn } from '@pyreon/core/internal'
import { effect, runUntracked } from '@pyreon/reactivity'
import { mountOwned } from './mount'
import { runMount } from './on-mount'

export interface KeepAliveProps extends Props {
  /**
   * True when this slot's children should be visible: a value or an accessor
   * (`active={() => route() === '/a'}`), like `<Show when>`. The compiler turns
   * `active={isA}` / `active={isA()}` into a reactive prop that already reads
   * the value. When false, children are CSS-hidden but remain mounted —
   * effects and signals stay alive. Defaults to true.
   */
  active?: boolean | (() => boolean)
  children?: VNodeChild
}

/**
 * KeepAlive — mounts its children once and keeps them alive even when hidden.
 *
 * Unlike conditional rendering (which destroys and recreates component state),
 * KeepAlive CSS-hides the children while preserving all reactive state,
 * scroll position, form values, and in-flight async operations.
 *
 * Children are mounted imperatively on first activation and are never unmounted
 * while the KeepAlive itself is mounted.
 *
 * Multi-slot pattern (one KeepAlive per route):
 * @example
 * h(Fragment, null, [
 *   h(KeepAlive, { active: () => route() === "/a" }, h(RouteA, null)),
 *   h(KeepAlive, { active: () => route() === "/b" }, h(RouteB, null)),
 * ])
 *
 * With JSX:
 * @example
 * <>
 *   <KeepAlive active={() => route() === "/a"}><RouteA /></KeepAlive>
 *   <KeepAlive active={() => route() === "/b"}><RouteB /></KeepAlive>
 * </>
 */
function KeepAlive(props: KeepAliveProps): VNodeChild {
  const containerRef = createRef<HTMLElement>()
  let childCleanup: (() => void) | null = null
  let childMounted = false
  let gone = false
  let isActive = true
  _keepErrorsIn(() => childMounted && !isActive)

  onMount(() => {
    const container = containerRef.current
    if (!container) return

    const e = effect(() => {
      const active = props.active
      isActive = (typeof active === 'function' ? active() : active) ?? true

      if (!childMounted) {
        // Mount children UNTRACKED — child setup must not subscribe this effect.
        // Otherwise an unrelated signal flip re-runs KeepAlive, runCleanup()
        // disposes the children's inner effects (collected as inner effects of
        // this run), and the `if (!childMounted)` guard skips re-mount, leaving
        // the children permanently un-reactive while still rendered.
        runMount(container, runUntracked, () => {
          childCleanup = mountOwned(props.children ?? null, container, null)
          childMounted = true
          // Unmounted while they were built: nobody else will end them.
          if (gone) childCleanup()
        })
      }

      // Show/hide without unmounting — state is fully preserved
      container.style.display = isActive ? '' : 'none'
    })

    return () => {
      gone = true
      e.dispose()
      childCleanup?.()
    }
  })

  // `display: contents` makes the wrapper transparent to layout
  // (children appear as if directly in the parent flow)
  return h('div', { ref: containerRef, style: 'display: contents' })
}

// Marked native so compat-mode jsx() runtimes skip wrapCompatComponent — this
// component needs Pyreon's setup frame. ASSIGNMENT + /* @__PURE__ */ rather than
// a bare `nativeCompat(X)` statement: inside the built lib's shared chunk a bare
// call is an unremovable side effect that RETAINS the whole component body in
// every consumer bundle that never imports it (~1.5KB gz measured). The PURE
// annotation lets the bundler drop it when the export is unused.
const _KeepAlive = /* @__PURE__ */ nativeCompat(KeepAlive)
export { _KeepAlive as KeepAlive }
