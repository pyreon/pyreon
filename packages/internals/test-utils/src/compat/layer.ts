import type { VNode, VNodeChild } from '@pyreon/core'
import type {
  cloneElement,
  CompatType,
  Component,
  createContext,
  flushSync,
  forwardRef,
  memo,
  PureComponent,
  Root,
  startTransition,
  StrictMode,
  unstable_batchedUpdates,
  use,
  useContext,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from '@pyreon/runtime-dom/compat'
import { flushCompat } from '@pyreon/runtime-dom/compat'

type Keyed<P> = (P & { key?: string | number; ref?: unknown }) | null

/** What the React and the Preact layer export under the same names: the cases run against both. */
export interface CompatLayer {
  /** `react` or `preact`, for the titles. */
  name: string
  h: {
    <P extends object>(type: CompatType<P>, props?: Keyed<P>, ...children: VNodeChild[]): VNode
    (type: string | symbol, props?: Keyed<Record<string, unknown>>, ...children: VNodeChild[]): VNode
  }
  Fragment: symbol
  cloneElement: typeof cloneElement
  Component: typeof Component
  PureComponent: typeof PureComponent
  createContext: typeof createContext
  flushSync: typeof flushSync
  forwardRef: typeof forwardRef
  memo: typeof memo
  startTransition: typeof startTransition
  StrictMode: typeof StrictMode
  unstable_batchedUpdates: typeof unstable_batchedUpdates
  use: typeof use
  useContext: typeof useContext
  useEffect: typeof useEffect
  useEffectEvent: typeof useEffectEvent
  useImperativeHandle: typeof useImperativeHandle
  useLayoutEffect: typeof useLayoutEffect
  useMemo: typeof useMemo
  useRef: typeof useRef
  useState: typeof useState
  useSyncExternalStore: typeof useSyncExternalStore
  /** A root in `el` that has shown nothing yet. */
  root: (el: Element) => Root
  hydrate: (el: Element, view: VNodeChild) => void
  /** Runs `fn` and everything it leads to: renders, effects, and what those change. */
  act: (fn: () => void) => Promise<void>
}

/** `act` for a layer that has none of its own. */
export async function compatAct(fn: () => void): Promise<void> {
  fn()
  for (let i = 0; i < 3; i++) {
    flushCompat()
    await Promise.resolve()
  }
}
