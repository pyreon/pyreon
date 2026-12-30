/**
 * Class components of the React and the Preact layer. One instance of the class
 * lives as long as the component stands at its place in the tree. An app
 * without classes carries none of this: the body is found on the prototype.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { shallowEqualProps } from '@pyreon/core/compat'
import { _requestOwner } from '@pyreon/reactivity/internal'
import {
  CLASS_BODY,
  type CompatContext,
  type CompatRef,
  getHookIndex,
  keepLast,
  requireInstance,
  useContext,
  useErrorsBelow,
  useImperativeHandle,
} from './compat-hooks'
import { type CompatEffect, endEffect, LAYOUT } from './compat-effects'
import type { CompatInstance } from './compat-instance'
import { keep } from './compat-run'
import { noop } from './mount'

type Any = Record<string, unknown>

/** What a class may have besides its methods. */
interface ComponentClass {
  new (props: Props, context: unknown): Component<Props, Any>
  contextType?: CompatContext<unknown>
  defaultProps?: Props
  getDerivedStateFromProps?: (props: Props, state: Any) => Any | null
  getDerivedStateFromError?: (err: unknown) => Any | null
}

/** Fill in `defaultProps` for what was not given. */
export function withDefaults(type: Function, props: Props): Props {
  const { defaultProps } = type as { defaultProps?: Props }
  for (const key in defaultProps) if (props[key] === undefined) props[key] = defaultProps[key]

  return props
}

/** Call a lifecycle method by its name, or by the `UNSAFE_` name React gave the old ones. */
function call(c: Instance, name: string, ...args: unknown[]): void {
  const methods = c as unknown as Record<string, ((...args: unknown[]) => void) | undefined>
  const method = methods[name] ?? methods[`UNSAFE_${name}`]
  method?.apply(c, args)
}

type Instance = Component<Props, Any>

/** Make the instance of the class that stands at `x`. */
function create(type: ComponentClass, x: CompatInstance, props: Props, context: unknown): Instance {
  const c = keep(x, {}, () => new type(props, context))
  c._x = x
  x.hooks.push(c)
  const end: CompatEffect = { when: LAYOUT, fn: noop, owner: x, cleanup: () => c.componentWillUnmount?.() }
  x.ends.push(() => endEffect(end))

  return c
}

/** The state of this render: what was set since the last one, and what the class makes of the new props. */
function takeState(type: ComponentClass, c: Instance, props: Props): Any {
  const state = c._next ?? c.state
  const derive = type.getDerivedStateFromProps

  return derive ? { ...state, ...derive(props, state) } : state
}

/** Hook: a class with one of the two error methods is a boundary. */
function useErrorMethods(type: ComponentClass, c: Instance): void {
  if (!type.getDerivedStateFromError && !c.componentDidCatch) return
  useErrorsBelow((err) => {
    const change = type.getDerivedStateFromError?.(err)
    if (change) c.setState(change)
    c.componentDidCatch?.(err, { componentStack: '' })
  })
}

/** The body of a class component: one run is one render. */
function classBody(type: ComponentClass): (props: Props) => VNodeChild {
  return ({ ref, ...given }) => {
    const x = requireInstance()
    const context = type.contextType && useContext(type.contextType)
    const props = withDefaults(type, given)
    const kept = x.hooks[getHookIndex()] as Instance | undefined
    const c = kept ?? create(type, x, props, context)
    const { props: oldProps, state: oldState } = c
    // The old methods run only in a class that has none of the new ones.
    const isOld = !type.getDerivedStateFromProps && !c.getSnapshotBeforeUpdate
    if (isOld && !kept) keep(x, {}, () => call(c, 'componentWillMount'))
    if (isOld && kept && c._given !== x.props) call(c, 'componentWillReceiveProps', props, context)
    const state = takeState(type, c, props)
    // What these methods set is part of this render.
    x.asked = []
    const mustRender = !kept || c._force || context !== c.context
    const skips = !mustRender && c.shouldComponentUpdate?.(props, state, context) === false
    if (isOld && kept && !skips) call(c, 'componentWillUpdate', props, state, context)
    Object.assign(c, { props, state, context, _given: x.props, _next: null, _force: false })
    useImperativeHandle(ref as CompatRef<unknown>, () => c, [ref])
    useErrorMethods(type, c)
    const after = (fn: () => void): void => {
      x.effects.push({ when: LAYOUT, owner: x, fn: () => void fn() })
    }
    const callbacks = c._calls.splice(0).map((fn) => () => fn.call(c))
    if (skips) {
      callbacks.forEach(after)

      return keepLast(x, x.out)
    }
    const out = c.render(props, state, context)
    if (kept) {
      const snapshot = c.getSnapshotBeforeUpdate?.(oldProps, oldState)
      after(() => c.componentDidUpdate?.(oldProps, oldState, snapshot))
    } else after(() => c.componentDidMount?.())
    callbacks.forEach(after)
    // A server shows a class once.
    if (_requestOwner()) x.asked = []

    return out
  }
}

/**
 * The base of class components, with React's and Preact's lifecycle.
 *
 * `setState` merges into the next state; `this.state` is that state from the
 * next render on, as in the original libraries.
 */
export class Component<P extends object = Props, S extends object = Any, Snapshot = unknown> {
  props: P
  state: S
  context: unknown

  /** @internal The place it stands at; none for an instance made by hand. */
  _x: CompatInstance | null = null
  /** @internal The state of the next render. */
  _next: S | null = null
  /** @internal */
  _force = false
  /** @internal Callbacks given to `setState`. */
  _calls: (() => void)[] = []
  /** @internal The props object of the last render. */
  _given: unknown = null

  componentDidMount?(): void
  componentDidUpdate?(prevProps: P, prevState: S, snapshot?: Snapshot): void
  componentWillUnmount?(): void
  shouldComponentUpdate?(nextProps: P, nextState: S, nextContext: unknown): boolean
  getSnapshotBeforeUpdate?(prevProps: P, prevState: S): Snapshot | null
  componentDidCatch?(error: unknown, info: { componentStack: string }): void

  constructor(props: P, context?: unknown) {
    this.props = props
    this.state = {} as S
    this.context = context
  }

  /** Merge `partial` into the state and render again. `callback` runs once that is on the page. */
  setState(
    partial: Partial<S> | null | ((prev: S, props: P) => Partial<S> | null),
    callback?: () => void,
  ): void {
    const from = this._next ?? this.state
    const change = typeof partial === 'function' ? partial(from, this.props) : partial
    if (change) {
      const next = { ...from, ...change }
      if (this._x) this._next = next
      else this.state = next
    }
    if (callback) this._calls.push(callback)
    if (change || callback) this._x?.scheduleRerender()
  }

  /** Render again without asking `shouldComponentUpdate`. */
  forceUpdate(callback?: () => void): void {
    this._force = true
    if (callback) this._calls.push(callback)
    this._x?.scheduleRerender()
  }

  render(_props?: P, _state?: S, _context?: unknown): VNodeChild {
    return null
  }

  /** @internal */
  [CLASS_BODY](type: Function): Function {
    return classBody(type as ComponentClass)
  }
}

/** A class component that renders again only when its props or its state changed (shallowly). */
export class PureComponent<
  P extends object = Props,
  S extends object = Any,
  Snapshot = unknown,
> extends Component<P, S, Snapshot> {
  override shouldComponentUpdate(nextProps: P, nextState: S): boolean {
    return !(
      shallowEqualProps(this.props as Any, nextProps as Any) &&
      shallowEqualProps(this.state as Any, nextState as Any)
    )
  }
}

// ─── Types ───────────────────────────────────────────────────────────────────

/** What an element can be made of, besides a tag: a function component or a class. */
export type CompatType<P extends object> =
  | ComponentFn<P>
  | (new (props: P, context?: unknown) => Component<P, object>)
