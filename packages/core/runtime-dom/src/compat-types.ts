/** The names of types that React and Preact share. Each layer adds the types of its events. */
import type { VNode, VNodeChild } from '@pyreon/core'
import type { Component } from './compat-class'
import type { CompatContext, CompatRef } from './compat-hooks'
import type { PropsOf, TagElements } from './compat-jsx'

/**
 * A handler of an event. Its parameter is checked in both directions, as in
 * React's and Preact's types: core knows a `<div>` as an `HTMLElement`, and a
 * handler for the event of an `HTMLDivElement` fits it. One for another element
 * or another event does not.
 */
export type EventHandler<E> = { bivarianceHack(event: E): void }['bivarianceHack']

export type ReactNode = VNodeChild
/** An element, with what is known of its props and its type. */
export type ReactElement<P = unknown, T = VNode['type']> = VNode & { props: P; type: T }
export type Key = string | number

export interface FunctionComponent<P = object> {
  (props: P): VNodeChild
  displayName?: string | undefined
}

export type FC<P = object> = FunctionComponent<P>
export type PropsWithChildren<P = unknown> = P & { children?: ReactNode }
/** Asks for the key only: `P extends { ref?: unknown }` compares every attribute of every tag for an `ElementType`. */
export type PropsWithoutRef<P> = P extends unknown ? ('ref' extends keyof P ? Omit<P, 'ref'> : P) : P

export interface ComponentClass<P = object, S = object> {
  new (props: P, context?: unknown): Component<P & object, S & object>
  displayName?: string | undefined
  defaultProps?: Partial<P> | undefined
}

export type ComponentType<P = object> = ComponentClass<P> | FunctionComponent<P>
// oxlint-disable-next-line typescript/no-explicit-any -- as in React: which props fit is known only where the component is chosen
type AnyProps = any

/** A tag, or a component. With `P`, a component that takes these props. */
export type ElementType<P = AnyProps, Tag extends keyof TagElements = keyof TagElements> =
  | Tag
  | ComponentType<P>

export type Dispatch<A> = (action: A) => void
export type SetStateAction<S> = S | ((prev: S) => S)
export type Reducer<S, A> = (state: S, action: A) => S
/** A reducer that needs no action, and the `dispatch` for it. */
export type ReducerWithoutAction<S> = (state: S) => S
export type DispatchWithoutAction = () => void
export type AnyActionArg = [] | [unknown]
/** `dispatch` with the arguments that the reducer takes after the state. */
export type ActionDispatch<Args extends AnyActionArg> = (...args: Args) => void
/** The state of a reducer. */
export type ReducerState<R extends (state: never, action: never) => unknown> = ReturnType<R>
export type EffectCallback = () => void | (() => void)
export type DependencyList = readonly unknown[]

/** The type of a context's value. */
export type ContextType<C> = C extends CompatContext<infer T> ? T : never

export interface ProviderProps<T> {
  value: T
  children?: ReactNode
}

export interface ConsumerProps<T> {
  children: (value: T) => ReactNode
}

/** What an error boundary gets besides the error. */
export interface ErrorInfo {
  componentStack?: string | null | undefined
}

export type Ref<T> = CompatRef<T>
export type RefObject<T> = { current: T | null }
export type MutableRefObject<T> = { current: T }
/** Checked in both directions like {@link EventHandler}: a ref of an `HTMLElement` fits a `<div>`. */
export type RefCallback<T> = { bivarianceHack(instance: T | null): void }['bivarianceHack']
export type ForwardedRef<T> = RefObject<T> | RefCallback<T> | null

/** What JSX takes from every element and component besides its props. */
export interface Attributes {
  key?: Key | undefined
}

export interface RefAttributes<T> extends Attributes {
  ref?: Ref<T>
}

export interface ClassAttributes<T> extends RefAttributes<T> {}

/** What `forwardRef` takes. */
export interface ForwardRefRenderFunction<T = unknown, P = object> {
  (props: P, ref: ForwardedRef<T>): VNodeChild
  displayName?: string | undefined
}

/** What `forwardRef` and `memo` return: a component that can have a name. */
export interface NamedComponent<P = object> {
  (props: P): VNodeChild
  displayName?: string | undefined
}

// React's names for the components that `memo`, `forwardRef`, `lazy` and
// `createContext` make. Here they are functions, without a `$$typeof` or a `type`.
export type ExoticComponent<P = object> = NamedComponent<P>
export type NamedExoticComponent<P = object> = NamedComponent<P>
export type ForwardRefExoticComponent<P> = NamedComponent<P>
export type MemoExoticComponent<T extends ComponentType<AnyProps>> = NamedComponent<PropsOf<object, T>>
export type LazyExoticComponent<T extends ComponentType<AnyProps>> = NamedComponent<PropsOf<object, T>>
export type ProviderExoticComponent<P> = NamedComponent<P>
export type Provider<T> = NamedComponent<ProviderProps<T>>
export type Consumer<T> = NamedComponent<ConsumerProps<T>>

/** The props of `<Suspense>`. */
export interface SuspenseProps {
  fallback?: ReactNode
  children?: ReactNode
}
