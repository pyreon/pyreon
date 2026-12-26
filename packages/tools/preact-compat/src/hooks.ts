/**
 * @pyreon/preact-compat/hooks
 *
 * Preact-compatible hooks — separate import like `preact/hooks`.
 *
 * Components re-render on state change — just like Preact. Hooks return plain
 * values and use deps arrays for memoization. Existing Preact code works
 * unchanged when paired with `pyreon({ compat: "preact" })` in your vite config.
 */

import {
  type ErrorInfo,
  firstState,
  memo as compatMemo,
  noteHook,
  useErrorsBelow,
  useReducer as useReducerHook,
  useState,
} from '@pyreon/runtime-dom/compat'

// The same code as in `@pyreon/react-compat`.
export {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from '@pyreon/runtime-dom/compat'

export type {
  DependencyList as Inputs,
  Dispatch,
  EffectCallback,
  ErrorInfo,
  Reducer,
  SetStateAction as StateUpdater,
} from '@pyreon/runtime-dom/compat'
export type CreateHandle = () => object

// ─── memo ───────────────────────────────────────────────────────────────────

/** `memo`: renders again only when the props change. Its name is `Memo(Name)`, as in Preact. */
export const memo: typeof compatMemo = (component, areEqual) => {
  const memoized = compatMemo(component, areEqual)
  memoized.displayName = `Memo(${memoized.displayName})`

  return memoized
}

// ─── useReducer ─────────────────────────────────────────────────────────────

/** `useReducer`: `[state, dispatch]`. Preact calls a function given as the first state; React keeps it. */
export function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initial: S | (() => S),
): [S, (action: A) => void]
export function useReducer<S, A, I>(
  reducer: (state: S, action: A) => S,
  initialArg: I,
  init: (arg: I) => S,
): [S, (action: A) => void]
export function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initial: S,
  init: (arg: S) => S = firstState,
): [S, (action: A) => void] {
  return useReducerHook(reducer, initial, init)
}

// ─── useDebugValue ──────────────────────────────────────────────────────────

/**
 * Preact-compatible `useDebugValue` — no-op in Pyreon (no Preact DevTools integration).
 */
export function useDebugValue<T>(_value: T, _format?: (v: T) => unknown): void {}

// ─── useTransition ──────────────────────────────────────────────────────

/**
 * Preact-compatible `useTransition` — returns `[isPending, startTransition]`.
 *
 * In Pyreon's signal-based reactivity there is no concept of concurrent
 * rendering lanes. The callback is executed synchronously and `isPending`
 * is always `false`. This shim exists so Preact/React code that uses
 * `useTransition` compiles and runs without changes.
 */
export function useTransition(): [boolean, (fn: () => void) => void] {
  noteHook()

  return [false, startTransition]
}

const startTransition = (fn: () => void): void => {
  fn()
}

// ─── useDeferredValue ───────────────────────────────────────────────────

/**
 * Preact-compatible `useDeferredValue` — returns the value as-is.
 *
 * In Pyreon's signal-based reactivity there are no concurrent rendering lanes,
 * so the value is never "deferred". This shim exists so Preact/React code that
 * uses `useDeferredValue` compiles and runs without changes.
 */
export function useDeferredValue<T>(value: T): T {
  noteHook()
  return value
}

// ─── useErrorBoundary ────────────────────────────────────────────────────────

/**
 * Preact-compatible `useErrorBoundary`: this component takes the errors of what
 * it shows, from a render, an effect or a cleanup. Returns the error (or
 * `undefined`) and a function that forgets it, so that the content is tried
 * again. `callback` runs once per error. An error of the component itself goes
 * to the boundary above, as in Preact.
 *
 * @example
 * const [error, retry] = useErrorBoundary((err) => report(err))
 * if (error) return <button onClick={retry}>{error.message}</button>
 */
export function useErrorBoundary(
  callback?: (error: Error, errorInfo: ErrorInfo) => void,
): [error: Error | undefined, resetError: () => void] {
  const [error, setError] = useState<Error | undefined>(undefined)
  useErrorsBelow((err) => {
    callback?.(err as Error, {})
    // A thrown function is an error like any other, not an updater.
    setError(() => err as Error)
  }, true)

  return [error, () => setError(undefined)]
}
