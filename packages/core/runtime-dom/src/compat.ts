/**
 * `@pyreon/runtime-dom/compat` — what the compat layers share: component
 * instances that run again on every render, and React's hooks, classes and
 * roots on top of them. NOT public API: it moves in lockstep with
 * `@pyreon/{react,preact,vue,solid,svelte}-compat` and carries no semver
 * promise. See "What counts as public API" on the stability page.
 */
export { type CompatType, Component, PureComponent, withDefaults } from './compat-class'
export { hostVNode, type WrapHandler } from './compat-dom'
export {
  cloneElement,
  type CompatContext,
  compatElement,
  type CompatRef,
  createContext,
  elementArgs,
  firstState,
  forwardRef,
  getCurrentInstance,
  getHookIndex,
  memo,
  noteHook,
  renderBody,
  tooOften,
  use,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useErrorsBelow,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  wrapComponent,
} from './compat-hooks'
export { type CompatEffect, endEffect, INSERTION, LAYOUT, PASSIVE } from './compat-effects'
export {
  compatComponent,
  CompatInstance,
  type CompatState,
  flushCompat,
  queueEffect,
  takeTurn,
  type Turn,
} from './compat-instance'
export { rootKids } from './compat-kind'
export { isPlainFunction } from './compat-props'
export { runAgain, setUp } from './compat-run'
export { showValue } from './compat-field'
export type { LiveFragment } from './live-fragment'
export type {
  AriaOf,
  AttributesOf,
  CommonAttributes,
  HandlersOf,
  JSX,
  OwnProps,
  PropsOf,
  RefOf,
  TagsOf,
} from './compat-jsx'
export { flushSync, startTransition, StrictMode, unstable_batchedUpdates } from './compat-react'
export { endRootOf, hydrateInto, renderInto, type Root, rootOf } from './compat-root'
export type {
  ActionDispatch,
  AnyActionArg,
  Attributes,
  ClassAttributes,
  ComponentClass,
  ComponentType,
  Consumer,
  ConsumerProps,
  ContextType,
  DependencyList,
  Dispatch,
  DispatchWithoutAction,
  EffectCallback,
  ElementType,
  ErrorInfo,
  EventHandler,
  ExoticComponent,
  FC,
  ForwardedRef,
  ForwardRefExoticComponent,
  ForwardRefRenderFunction,
  FunctionComponent,
  Key,
  LazyExoticComponent,
  MemoExoticComponent,
  MutableRefObject,
  NamedExoticComponent,
  PropsWithChildren,
  PropsWithoutRef,
  Provider,
  ProviderExoticComponent,
  ProviderProps,
  ReactElement,
  ReactNode,
  Reducer,
  ReducerState,
  ReducerWithoutAction,
  Ref,
  RefAttributes,
  RefCallback,
  RefObject,
  SetStateAction,
  SuspenseProps,
} from './compat-types'
