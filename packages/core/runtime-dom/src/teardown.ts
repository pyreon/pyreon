import { reportError } from '@pyreon/core'
import { dispatchToErrorBoundary } from '@pyreon/core/internal'
import { _isFlowControl, _t } from '@pyreon/reactivity/internal'

type Phase = Parameters<typeof reportError>[0]['phase']

/** Hand an error of user code to the registered error handlers. */
export function report(component: string, phase: Phase, error: unknown, props?: unknown): void {
  reportError({ component, phase, error, timestamp: Date.now(), props: props as Record<string, unknown> })
}

/**
 * Run user code around a component's life, passing it `arg`: an `onMount` hook
 * (`mounting`), an `onUnmount` hook or `onMount` cleanup (`component` = its
 * name), or a ref receiving `null` (`component` = null). A throw is logged as
 * `[Pyreon] Error in onMount hook of <Name>`, `… onUnmount hook of <Name>` or
 * `[Pyreon] Error in ref callback` and reported (`phase: 'mount' | 'unmount'`);
 * the label is built only then. An error boundary around the component takes what an
 * `onMount` hook throws, and reports it. Not a `redirect()` or `notFound()`: they are answers
 * of a page while it is built, also on the server, where no hook runs. It never stops the work around it: the next
 * hook, the rest of the component unmount, the `<For>` update or root dispose
 * that triggered it. Without it, one throwing callback escaped a `<For>` update
 * as an unhandled effect error and left every row on screen, or threw out of a
 * root's unmount.
 */
export function guardHook<A>(fn: (arg: A) => unknown, component: string | null, arg?: A, mounting?: true): void {
  // With no tracking frame: a mount or unmount inside an effect's run (a
  // boundary, a root's dispose, a `<For>` update) must not subscribe that run
  // to what the callback reads, nor own an effect it creates. Saved and
  // restored in place: no closure, no extra call.
  const frame = _t.e
  const inner = _t.n
  _t.e = _t.n = null
  try {
    fn(arg as A)
  } catch (err) {
    if (mounting && !_isFlowControl(err) && dispatchToErrorBoundary(err)) return
    // `diagnose` (ERROR_PATTERNS) matches these messages.
    if (component === null) console.error('[Pyreon] Error in ref callback:', err)
    else if (mounting) console.error(`[Pyreon] Error in onMount hook of <${component}>:`, err)
    else console.error(`[Pyreon] Error in onUnmount hook of <${component}>:`, err)
    report(component ?? 'ref callback', mounting ? 'mount' : 'unmount', err)
  } finally {
    _t.e = frame
    _t.n = inner
  }
}

const clearCurrent = (ref: { current: unknown }): void => {
  ref.current = null
}

/**
 * A ref for an element that may have one of its own (a `<Transition>` child):
 * both get the element, and `null` at unmount. The own ref comes last, always:
 * an entering element then has its start classes on, so a ref that measures
 * does not make the browser compute its end state first.
 */
export function joinRefs<T>(own: unknown, added: (el: T | null) => void): unknown {
  if (!own) return added

  return (el: T | null) => {
    added(el)
    if (el === null) releaseRef(own)
    else setRef(own, el)
  }
}

/**
 * Call `fn` with no reader. What a component reads while it is set up, and what a ref reads, belongs to them. A run can be
 * going on around them: an accessor that builds a compiled element (`rows().map(…)`), an effect that mounts a page. That
 * run must not follow those reads, or it builds everything again on every change. An effect made in here still ends with
 * that run (`_t.n` stays).
 */
export function unread<A extends unknown[], T>(fn: (...args: A) => T, ...args: A): T {
  const reader = _t.e
  _t.e = null
  try {
    return fn(...args)
  } finally {
    _t.e = reader
  }
}

/** Hand a ref its element. */
export function giveRef(ref: unknown, el: unknown): void {
  unread(setRef, ref, el)
}

function setRef(ref: unknown, el: unknown): void {
  if (typeof ref === 'function') ref(el)
  else (ref as { current: unknown }).current = el
}

/**
 * Hand a ref `null` at unmount, guarded as above: a callback ref is called,
 * an object ref's `current` is cleared (its setter can be user code: a
 * signal-backed ref, a Proxy). A falsy ref (`ref={cond && r}`) is no ref.
 */
export function releaseRef(ref: unknown): void {
  if (!ref) return
  if (typeof ref === 'function') guardHook(ref as (el: null) => void, null, null)
  else guardHook(clearCurrent, null, ref as { current: unknown })
}
