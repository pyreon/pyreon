import { type Props, provide, reportError, type VNodeChild } from '@pyreon/core'
import {
  _createVNode,
  _isFlowControl,
  _takesUpdateErrors,
  ErrorBoundaryContext,
  type ErrorBoundaryHandler,
  nearestErrorBoundary,
} from '@pyreon/core/internal'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { currentInstance } from './current'
import type { Instance } from './instance'

/** A callback of `onErrorCaptured()`. `false` stops the error here. The component it came from is not passed. */
export type ErrorCapturedHook<TError = unknown> = (error: TError, instance: null, info: string) => boolean | void

type Boundary = ErrorBoundaryHandler | null

/** Where the error that is handed up came from, in Vue's words. An error that reaches the hooks through core has no other. */
let origin = 'render function'

/** The error nobody stopped, while it is thrown on: core then asks the same handlers a second time. */
let refused: { error: unknown } | null = null

/** The handlers made here. On a server `<ErrorBoundary>` waits for the throw, so only these may be called. */
const ours = new WeakSet<ErrorBoundaryHandler>()

function ask(handler: Boundary, error: unknown, from: string, isReported?: boolean): boolean {
  if (handler === null || (_requestOwner() && !ours.has(handler))) return false
  const outer = origin
  origin = from
  try {
    return handler(error, isReported)
  } finally {
    origin = outer
  }
}

/** Who gets an error of the code that runs: a component's own hooks are asked only for those below it. */
function boundaryNow(): Boundary {
  const instance = currentInstance()

  return instance ? instance.boundary : nearestErrorBoundary()
}

/** Whether `boundary` stopped the error: a hook above that returned `false`, or an `<ErrorBoundary>`. */
export function isStopped(error: unknown, from: string, boundary: Boundary = boundaryNow()): boolean {
  return ask(boundary, error, from)
}

/** Ask the components above, and throw what nobody stops. */
export function raise(error: unknown, from: string, boundary?: Boundary): null {
  if (isStopped(error, from, boundary)) return null
  if (!_requestOwner()) {
    refused = { error }
    queueMicrotask(() => {
      refused = null
    })
  }
  throw error
}

/**
 * Nobody takes the error of a component that starts. As in Vue the rest of the page goes on, and a change of what the component has
 * read brings it back. Development shows the error in its place.
 */
export function tell(error: unknown, component: string, props: Props): VNodeChild {
  reportError({ component, phase: 'setup', error, props, timestamp: Date.now() })
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the only trace of the failure in a production app without an error handler
  console.error(`[Pyreon] <${component}> threw during setup:`, error)
  if (process.env.NODE_ENV === 'production') return null
  const { message = String(error), stack = '' } = (error ?? {}) as Partial<Error>
  const style = 'color:#e53e3e;background:#fff5f5;padding:12px;border:2px solid;font:12px monospace;white-space:pre-wrap'

  return _createVNode('pre', { style }, [`[${component}] ${message}\n${stack}`], null)
}

/**
 * `fn` of the component being set up: an error in it goes to the components
 * above, and a stopped one gives `undefined`. They are looked up now, because
 * an `onUnmounted()` callback runs when those above may be gone.
 */
export function guarded<A extends unknown[], R>(
  from: string,
  fn: (...args: A) => R,
  boundary = boundaryNow(),
): (...args: A) => R | undefined {
  return (...args) => {
    try {
      return fn(...args)
    } catch (error) {
      raise(error, from, boundary)

      return undefined
    }
  }
}

/** {@link guarded}, and so is the promise that `fn` returns. */
export function guardedHook<A extends unknown[]>(
  from: string,
  fn: (...args: A) => unknown,
): (...args: A) => void {
  const boundary = boundaryNow()
  const run = guarded(from, fn, boundary)

  return (...args) => {
    const result = run(...args)
    if (result instanceof Promise) result.catch((error: unknown) => raise(error, from, boundary))
  }
}

/** Whether any component has asked for errors. Until then an event handler is left as it is. */
export let capturesErrors = false

/** What a component with `hooks` provides as the error boundary of everything below it. */
function capturing(hooks: ErrorCapturedHook[]): ErrorBoundaryHandler {
  const outer = boundaryNow()

  const runHooks = (error: unknown, from: string): boolean => {
    for (const hook of hooks) {
      try {
        if (hook(error, null, from) === false) return true
      } catch (hookError) {
        if (!ask(outer, hookError, 'errorCaptured hook')) {
          console.error('[Pyreon] A callback of onErrorCaptured() threw:', hookError)
        }
      }
    }

    return false
  }

  const handler = (error: unknown, isReported?: boolean): boolean => {
    if (refused !== null && refused.error === error) return false
    const from = origin
    // A `redirect()` or `notFound()` is an answer, not an error
    if (_isFlowControl(error) || !runHooks(error, from)) return ask(outer, error, from, isReported)
    if (!isReported) reportError({ component: 'onErrorCaptured', phase: 'render', error, timestamp: Date.now() })

    return true
  }
  ours.add(handler)
  capturesErrors = true
  _takesUpdateErrors()

  return handler
}

/** Ask `hook` for the errors of the components below `instance`, which is being set up. */
export function capture(instance: Instance, hook: ErrorCapturedHook): void {
  if (instance.captured) {
    instance.captured.push(hook)
    return
  }
  instance.captured = [hook]
  provide(ErrorBoundaryContext, capturing(instance.captured))
  // Its own errors are not below it.
  instance.x.above = (error) => isStopped(error, 'render function', instance.boundary)
}
