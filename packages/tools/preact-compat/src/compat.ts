/**
 * @pyreon/preact-compat/compat — the target of `preact/compat` in compat mode.
 *
 * `preact/compat` is Preact's React-shaped API in ONE module: the core
 * (`h`, `render`, `Component`, `createContext`, `createPortal`, …) together
 * with the hooks, `memo` / `forwardRef` and the functions that only React has.
 * Here that is the main entry plus `./hooks` and the code shared with
 * `@pyreon/react-compat`, so code written against `preact/compat` (and React
 * code aliased to it) finds its names in one place.
 */
import { Fragment, type VNodeChild } from '@pyreon/core'
import { isValidElement } from './index'

export * from './index'
export {
  forwardRef,
  memo,
  useCallback,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useErrorBoundary,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from './hooks'
export {
  flushSync,
  startTransition,
  StrictMode,
  unstable_batchedUpdates,
  use,
  useEffectEvent,
} from '@pyreon/runtime-dom/compat'

// ─── React's names for types ─────────────────────────────────────────────────

export type {
  DependencyList,
  Dispatch,
  EffectCallback,
  ElementType,
  FC,
  ForwardedRef,
  ForwardRefExoticComponent,
  ForwardRefRenderFunction,
  MemoExoticComponent,
  MutableRefObject,
  NamedExoticComponent,
  PropsWithChildren,
  PropsWithoutRef,
  ReactElement,
  ReactNode,
  Reducer,
  RefAttributes,
  SetStateAction,
} from '@pyreon/runtime-dom/compat'
export type {
  ComponentPropsWithoutRef,
  ComponentPropsWithRef,
  ComponentRef,
  ElementRef,
  HTMLProps,
  SVGProps,
} from './element-props'
export type { CreateHandle, Inputs } from './hooks'
/** What `createPortal` returns. */
export type ReactPortal = VNodeChild
export type {
  TargetedAnimationEvent as AnimationEvent,
  TargetedClipboardEvent as ClipboardEvent,
  TargetedCompositionEvent as CompositionEvent,
  TargetedDragEvent as DragEvent,
  TargetedFocusEvent as FocusEvent,
  TargetedKeyboardEvent as KeyboardEvent,
  TargetedMouseEvent as MouseEvent,
  TargetedPointerEvent as PointerEvent,
  TargetedToggleEvent as ToggleEvent,
  TargetedTouchEvent as TouchEvent,
  TargetedTransitionEvent as TransitionEvent,
  TargetedUIEvent as UIEvent,
  TargetedWheelEvent as WheelEvent,
  TargetedEvent as ChangeEvent,
  TargetedEvent as FormEvent,
  TargetedEvent as InvalidEvent,
  TargetedEvent as SyntheticEvent,
  GenericEventHandler as ChangeEventHandler,
  GenericEventHandler as FormEventHandler,
  GenericEventHandler as InvalidEventHandler,
} from './events'

// ─── What `react-is` asks ────────────────────────────────────────────────────

export { isValidElement as isElement }

/** `<>…</>` */
export const isFragment = (value: unknown): boolean => isValidElement(value) && value.type === Fragment

/** A component that `memo()` returned. As in Preact it is known by its name. */
export const isMemo = (value: unknown): boolean => {
  const name = (value as { displayName?: unknown } | null | undefined)?.displayName

  return typeof name === 'string' && name.startsWith('Memo(')
}

// `import React from 'preact/compat'`: of Preact's entries only this one has a default export.
export * as default from './compat'
