/**
 * One component at one place of the page, as Vue has it: `setup()` runs once,
 * its props stay one live object, and only the render function runs again. The
 * place, and with it the life of the instance, is the patch core's
 * (`@pyreon/runtime-dom/compat`), which the React and Preact layers share.
 *
 * A component that returns its elements and no render function runs again as a
 * whole. What `ref()`, `watch()` and the others made in its first run is then
 * handed out again, by the order of the calls.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { _isFlowControl, type ErrorBoundaryHandler, nearestErrorBoundary } from '@pyreon/core/internal'
import { type EffectScope, getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'
import { _disposeAll, _replayReads, _requestOwner, _sampleReads } from '@pyreon/reactivity/internal'
import { compatComponent, type CompatEffect, type CompatInstance, LAYOUT, runAgain, setUp } from '@pyreon/runtime-dom/compat'
import { registerAgain, runAs } from './current'
import { type ErrorCapturedHook, isStopped, raise, tell } from './errors'
import { Jobs } from './jobs'
import { ignoringOwnWrites } from './own-writes'
import { byDeclaredNames, camelCase, type NormalizedProps, resolveProp, warnInvalidProps } from './prop-options'
import { toShallowReactive, trigger } from './reactive'
import { Scope } from './scope'

export type Slots = Record<string, ((...args: unknown[]) => VNodeChild) | undefined>

/** When a lifecycle hook runs. */
export type Phase = 'beforeMount' | 'mounted' | 'beforeUpdate' | 'updated' | 'beforeUnmount' | 'unmounted'

type Setup = (props: Props, context: Instance) => VNodeChild

/** On what `defineComponent()` returns: its declared props and its name. */
export const OPTIONS: unique symbol = Symbol('vue-compat-options')

export interface Options {
  name: string
  props: NormalizedProps | undefined
}

/** A prop as it was given. A live one, below a Pyreon component, is its getter. */
const written = (props: Props, key: PropertyKey): unknown => {
  const d = Object.getOwnPropertyDescriptor(props, key)

  return d && (d.get ?? d.value)
}

/** The names of the props that are others in `given` than in `old`. */
const changedProps = (old: Props, given: Props): string[] =>
  [...new Set([...Reflect.ownKeys(old), ...Reflect.ownKeys(given)] as string[])].filter(
    (key) => key in old !== key in given || !Object.is(written(old, key), written(given, key)),
  )

/** Whether two `style` objects say the same. A render of the parent makes a new one each time, and Vue renders no child for that. */
function isSameStyle(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const [one, other] = [a as Props, b as Props]
  const names = Object.keys(one)

  return names.length === Object.keys(other).length && names.every((name) => name in other && Object.is(one[name], other[name]))
}

/** Let `to[key]` be what `read` returns: now, or at every read of a `live` prop. */
function define(to: Props, key: string, live: boolean, read: () => unknown): void {
  Object.defineProperty(to, key, {
    enumerable: true,
    configurable: true,
    ...(live ? { get: read } : { value: read(), writable: true }),
  })
}

export class Instance {
  readonly uid: number
  readonly proxy: Record<string, unknown> = {}
  /** The props as the component sees them, behind {@link props}. */
  private readonly seen: Props = {}
  /** One object for the whole life of the component. A new value is a change of its property. */
  readonly props: Props = toShallowReactive(this.seen)
  readonly slots: Slots
  /** What was given and is not declared, or everything when nothing is. */
  readonly attrs: Props
  /** The object behind {@link attrs}. */
  private readonly rest: Props = {}
  /** Who gets the errors of this component: `onErrorCaptured()` in it is asked only for those below. */
  readonly boundary: ErrorBoundaryHandler | null = nearestErrorBoundary()
  /** The owner of the setup: `inject()` finds in a hook what it finds there. */
  private readonly owner: EffectScope | null = getContextOwner()
  hooks: { [At in Phase]?: (() => void)[] } = {}
  /** What `inject()` finds for a key that the component itself provides. */
  outer: Map<string | symbol, unknown> | null = null
  /** What a server render waits for before it renders the component (`onServerPrefetch`). */
  prefetch: (() => Promise<void>) | null = null
  prefetches: (() => unknown)[] | null = null
  /** The setup is over: it can provide nothing more. */
  isSetUp = false
  isMounted = false
  /** The callbacks of its `onErrorCaptured()`. */
  captured: ErrorCapturedHook[] | null = null
  private ending: Scope | null = null
  /** What its watchers have to do before it renders. */
  readonly waiting: Jobs
  /** Its `updated` hooks wait. They are called once, however often it renders until then. */
  private updating = false
  private readonly defaults: Map<string, unknown> = new Map()
  /** The events whose `on…Once` handler was called. */
  private readonly emitted = new Set<string>()
  /** The render function, if the setup returned one. */
  private view: (() => VNodeChild) | null = null
  /** What the calls of a body without one made. */
  private made: unknown[] | null = []

  constructor(
    readonly x: CompatInstance,
    private readonly setup: Setup,
    private readonly options: Options | undefined,
  ) {
    this.uid = x.id
    this.waiting = new Jobs(x)
    this.attrs = options?.props ? toShallowReactive(this.rest) : this.props
    const { props } = this
    this.slots = {
      get default() {
        const { children } = props
        if (children === undefined) return undefined

        return (...args: unknown[]) => (typeof children === 'function' ? children(...args) : children) as VNodeChild
      },
    }
    this.take({}, x.props)
    x.skip = (given) => !this.update(given)
  }

  get name(): string {
    return this.options?.name || this.setup.name || 'Anonymous'
  }

  /** Calls the handler of the parent: `onMyEvent` for `myEvent` and for `my-event`, and `onMyEventOnce` the first time. */
  readonly emit = (event: string, ...args: unknown[]): void => {
    const { seen, emitted } = this
    const names = [event, camelCase(event)].map((name) => `on${name.charAt(0).toUpperCase()}${name.slice(1)}`)
    const name = names.find((it) => seen[it]) ?? (names[1] as string)
    const first = emitted.has(name) ? undefined : seen[`${name}Once`]
    if (first) emitted.add(name)
    for (const handler of [seen[name], first].flat()) if (typeof handler === 'function') handler(...args)
  }

  /** Ends with the component: its watchers, and what it gave to `onScopeDispose()`. */
  get scope(): Scope {
    if (!this.ending) {
      const scope = (this.ending = new Scope())
      this.x.ends.push(() => scope.stop())
    }

    return this.ending
  }

  /** Take the props of the parent's new render. Returns whether this component renders for them. */
  private update(given: Props): boolean {
    const old = this.x.props
    // Children are functions in Vue: nobody can tell whether they show the same.
    const hasChildren = old.children !== undefined || given.children !== undefined
    if (!hasChildren && changedProps(old, given).every((key) => key === 'style' && isSameStyle(written(old, key), written(given, key)))) return false
    this.take(old, given)
    while (this.waiting.next());

    return !this.x.dead
  }

  /** Take what the parent gives now instead of `old`. */
  private take(before: Props, now: Props): void {
    const declared = this.options?.props
    const [old, given] = declared ? [byDeclaredNames(before, declared), byDeclaredNames(now, declared)] : [before, now]
    const changed = changedProps(old, given)
    for (const key of this.isMounted || !declared ? changed : new Set([...declared.names, ...changed])) {
      this.show(key, given)
    }
    if (process.env.NODE_ENV !== 'production' && declared && (changed.length || !this.isMounted)) {
      runUntracked(() => warnInvalidProps(this.props, declared, this.options!.name))
    }
  }

  /** Show the given value of one prop to the component, and that it is gone. */
  private show(key: string, given: Props): void {
    const { seen, rest, defaults } = this
    const declared = this.options?.props
    const has = key in given
    const read = has ? () => given[key] : undefined
    const live = !!Object.getOwnPropertyDescriptor(given, key)?.get
    const change = !(key in seen) ? 'add' : 'set'
    if (declared?.names.includes(key)) {
      // Always there, at least as `undefined`.
      const prop = declared.props.get(key)
      define(seen, key, live, () => (prop ? resolveProp(prop, key, given, read, defaults) : read?.()))
    } else {
      const both = declared && key !== 'children' ? [rest, seen] : [seen]
      for (const to of both) {
        if (read) define(to, key, live, read)
        else delete to[key]
        if (to === rest) trigger(rest, key, read ? change : 'delete')
      }
    }
    trigger(seen, key, key in seen ? change : 'delete')
  }

  /** Run the setup, or a body without a render function for the first time. */
  private start(): VNodeChild {
    const { x, options } = this
    const reads: Parameters<typeof _sampleReads>[1] = []
    const body = (): VNodeChild => runAs(this, () => this.setup(this.props, this), this.made)
    let hasFailed = true
    // A plain function is all of its component: Vue calls it a render function.
    const out = this.guard(options ? 'setup function' : 'render function', () => {
      const given = setUp(x, () => (_requestOwner() ? runUntracked(body) : _sampleReads(body, reads)))
      hasFailed = false

      return given
    })
    const isView = typeof out === 'function'
    if (!isView && !_requestOwner()) _replayReads(reads)
    if (hasFailed && !options) {
      // The next run is its first one.
      registerAgain(this.made!)
      this.hooks = {}
      this.captured = null

      return out
    }
    this.isSetUp = true
    x.ends.unshift(() => {
      this.effect('beforeUnmount', null).fn()
      // Once the elements have left the page.
      if (this.hooks.unmounted) x.effects.push(this.effect('unmounted', null))
    })
    if (isView || hasFailed) {
      this.view = isView ? (out as () => VNodeChild) : () => out
      this.made = null
    }

    return out
  }

  /** Vue's order: `beforeUpdate`, the render, then the children and `updated`. */
  render(): VNodeChild {
    const { x, isMounted } = this
    const first = this.isSetUp ? null : { out: this.start() }
    const output = (): VNodeChild => (first && !this.view ? first.out : this.output())
    if (_requestOwner()) {
      const { prefetch } = this
      if (!prefetch) return [output()]
      this.prefetch = null
      const data = prefetch()
      if (this.view) return [data.then(output) as unknown as VNodeChild]
      // What a body showed before the data was there does not count, nor what it registered with Pyreon.
      x.waits = true
      x.out = data.then(() => runAgain(x)) as unknown as VNodeChild
      throw data
    }
    if (!this.isSetUp) return [output()]
    const { hooks } = this
    this.run(isMounted ? 'beforeUpdate' : 'beforeMount')
    // What that wrote is in the render that follows: it asks for no other one.
    x.asked = []
    const out = output()
    this.isMounted = true
    if (!isMounted) {
      if (hooks.mounted) x.effects.push(this.effect('mounted', x))
    } else if (hooks.updated && !this.updating) {
      this.updating = true
      // Also called when a parent takes the component away in the same flush.
      x.effects.push(this.effect('updated', null))
    }

    // A list is one place here, not the children of the component as in React.
    return [out]
  }

  private output(): VNodeChild {
    const { view } = this
    const body = (): VNodeChild =>
      view ? runAs(this, view, null, true) : runAs(this, () => this.setup(this.props, this), this.made)

    return this.guard('render function', () => ignoringOwnWrites(body))
  }

  /** An error goes to the components above. One that is stopped there shows nothing here. */
  private guard(from: string, fn: () => VNodeChild): VNodeChild {
    try {
      return fn()
    } catch (error) {
      if (this.isMounted || _requestOwner() || _isFlowControl(error)) return raise(error, from, this.boundary)

      return isStopped(error, from, this.boundary) ? null : tell(error, this.name, this.x.props)
    }
  }

  private effect(at: Phase, owner: CompatInstance | null): CompatEffect {
    return { when: LAYOUT, owner, fn: () => runWithContextOwner(this.owner, () => this.run(at)) }
  }

  /** Run the hooks of one kind. One that throws does not stop the others. */
  private run(at: Phase): void {
    if (at === 'updated') this.updating = false
    const list = this.hooks[at]
    if (!list) return
    runUntracked(() => _disposeAll(list.map((fn) => () => runAs(this, fn))))
  }
}

const wrappers = new WeakMap<Function, ComponentFn>()

/** The component the renderer mounts for a component of the app. */
export function wrapComponent(type: Function): ComponentFn {
  let wrapped = wrappers.get(type)
  if (!wrapped) {
    const { [OPTIONS]: options } = type as { [OPTIONS]?: Options }
    wrapped = compatComponent((x) => {
      if (process.env.NODE_ENV !== 'production') x.type = type
      const instance = (x.hooks[0] ??= new Instance(x, type as unknown as Setup, options)) as Instance

      return instance.render()
    })
    // For error reports and the devtools.
    Object.defineProperty(wrapped, 'name', { value: type.name })
    wrappers.set(type, wrapped)
    // A wrapper that comes back (a `lazy()` given to a route) is not wrapped again.
    wrappers.set(wrapped, wrapped)
  }

  return wrapped
}
