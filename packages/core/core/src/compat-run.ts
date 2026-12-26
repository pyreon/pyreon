import {
  type EffectScope,
  effectScope,
  getContextOwner,
  getCurrentScope,
  runUntracked,
  setContextOwner,
  setCurrentScope,
} from '@pyreon/reactivity'
import {
  _currentScope,
  _devOwner,
  _disposeAll,
  _errorHandler,
  _requestOwner,
  _swapPendingOwner,
} from '@pyreon/reactivity/internal'
import { _layerName } from './app-component'
import { _endParts, _lendParts, _nextParts, type Part, type PartsHolder, _showParts } from './compat-parts'
import { _runHooked, _takeHooks, dispatchToErrorBoundary } from './component'
import { h } from './h'
import { _peekCurrentHooks, EMPTY_HOOKS, PENDING_HOOKS, setCurrentHooks } from './lifecycle'
import type { LifecycleHooks, VNodeChild } from './types'

/** What a layer keeps for one component, from its first run to its end. */
interface Instance extends PartsHolder {
  unmounted: boolean
  unmountCallbacks: (() => void)[]
  /** Made by the first `_instanceScope()`. */
  scope?: EffectScope | undefined
}

/** The scope of the run whose body is running. */
let _runScope: EffectScope | null = null

/** One run of the body of a component. */
export interface CompatRun {
  /** What the body gave. */
  content: VNodeChild
  /** What the body threw. All it had set up is over: start nothing for this run, and return what `show()` gives. */
  failed: { error: unknown } | null
  /** What to mount: Pyreon's own hooks of the run start with the content, and end when it goes. */
  show: () => VNodeChild
  /** The content is not shown: end what the run has set up. */
  drop: () => void
}

/** A component to mount in place of `component`, with its name in error reports and in the devtools. */
function standIn(component: Function, type: () => VNodeChild): VNodeChild {
  Object.defineProperty(type, 'name', { value: component.name })

  // door: a function of this file that gives what the body has given, or throws what it threw
  return h(type, null)
}

/** What to mount for a run whose body threw. `onPage`: the mount shows an earlier run. */
function showError(error: unknown, component: Function, onPage: boolean): VNodeChild {
  const fail = (): never => {
    throw error
  }
  // On a server the boundary waits for the throw.
  if (_requestOwner()) return fail()
  // The mount of the layer's own component goes on, so what the instance keeps ends with it, and its state can bring it back.
  if (!onPage) return standIn(component, fail)

  return dispatchToErrorBoundary(error) ? null : fail()
}

/**
 * For one mount of a Vue, Solid or Svelte component: a function that runs its body. The layer calls it again when the state
 * changes, and rebuilds what it showed. So Pyreon's own hooks work in every run: `onMount`, `useHead`, `useQuery` and an
 * `effect()` belong to the run, and end when the next one replaces it.
 *
 * The body runs before the content of the run before is gone: a ref still holds its element, and a body that throws leaves the
 * page as it is. What it sets up waits for the component that `show()` gives, which takes it over.
 */
export function _compatRuns(instance: Instance, component: Function, body: () => VNodeChild): () => CompatRun {
  let onPage = false

  return () => {
    const run = startRun(instance, component, body)
    const { failed, show } = run
    run.show = () => {
      if (failed) return showError(failed.error, component, onPage)
      onPage = true

      return show()
    }

    return run
  }
}

/** What starts with the content: a mount hook of Pyreon. */
type Start = NonNullable<LifecycleHooks['mount']>[number]

/** Make a part of a hook of Pyreon. The hooks it has registered itself start with the content of this run, and end with the part. */
function outlive<T>(starts: Start[], make: () => T): { value: T; scope: EffectScope } {
  const scope = effectScope()
  scope._parent = getContextOwner()
  const run = <R>(fn: () => R): R => runUntracked(() => scope.runInScope(fn))
  let value!: T
  let failed = null as CompatRun['failed']
  const hooks = _hooksOfRun(() => {
    try {
      value = run(make)
    } catch (error) {
      failed = { error }
    }
  })
  const { mount, unmount, update } = hooks ?? EMPTY_HOOKS
  if (unmount) scope.add(() => _disposeAll(unmount))
  if (failed) {
    scope.dispose()
    throw failed.error
  }
  for (const fn of update ?? []) scope.addUpdateHook(fn)
  for (const fn of mount ?? []) {
    starts.push(() => {
      const end = run(fn)
      if (typeof end === 'function') scope.add(end)
    })
  }

  return { value, scope }
}

/** The content of a run with `parts` is about to be mounted. The last ones end with the component. */
function showParts(instance: Instance, parts: Part[]): void {
  if (!instance.parts) {
    instance.parts = []
    instance.unmountCallbacks.push(() => _endParts([...instance.parts!, ...(instance.nextParts ?? [])]))
  }
  _nextParts(instance, parts)
}

function startRun(instance: Instance, component: Function, body: () => VNodeChild): CompatRun {
  // On a server the request owns the effects, and `provide()` ends with the component around this.
  const scope = _requestOwner() ? null : effectScope()
  const starts: Start[] = []
  const parts = scope && _lendParts(instance, scope, (make) => outlive(starts, make))
  const outerRun = _runScope
  const outerScope = _currentScope()
  const outerOwner = getContextOwner()
  const outerPending = _swapPendingOwner(scope)
  const outerLate = _devOwner?.late
  if (scope) {
    scope._parent = outerOwner
    _runScope = scope
    setCurrentScope(scope)
  }
  if (process.env.NODE_ENV !== 'production') _devOwner!.late = false
  let failed = null as CompatRun['failed']
  let content: VNodeChild
  let hooks = EMPTY_HOOKS
  let owner = outerOwner
  try {
    // An error is caught inside, or the hooks registered before it would be lost.
    content = _runHooked(() => {
      try {
        return body()
      } catch (error) {
        failed = { error }

        return null
      }
    }, {})
    hooks = _takeHooks()
    owner = getContextOwner()
    if (hooks.update) for (const fn of hooks.update) scope?.addUpdateHook(fn)
  } finally {
    _runScope = outerRun
    setCurrentScope(outerScope)
    setContextOwner(outerOwner)
    _swapPendingOwner(outerPending)
    if (process.env.NODE_ENV !== 'production') _devOwner!.late = outerLate!
  }
  const drop = (): void => {
    if (parts) _endParts(parts, instance.parts)
    scope?.dispose()
    if (hooks.unmount) _disposeAll(hooks.unmount)
  }
  // A server unmounts nothing.
  if (failed && scope) drop()

  const run: CompatRun = {
    content,
    failed,
    show() {
      const Shown = (): VNodeChild => {
        if (parts?.length || instance.parts?.length) {
          showParts(instance, parts!)
          setCurrentHooks({ ...hooks, update: null, mount: [() => _showParts(instance), ...starts.splice(0), ...(hooks.mount ?? [])] })
        } else if (hooks !== EMPTY_HOOKS) setCurrentHooks({ ...hooks, update: null })
        // It has called `provide()`
        if (owner !== outerOwner) setContextOwner(owner)
        if (scope && !scope._isDroppable()) _currentScope()?.add(scope.dispose.bind(scope))
        if (process.env.NODE_ENV !== 'production' && hooks.mount) _devCountStart(instance, component)

        return run.content
      }

      return standIn(component, Shown)
    },
    drop,
  }

  return run
}

/** Runs that ask for the next one while they are built, and how often each component ran among them. Null outside of a run. */
let _chain: Map<object, number> | null = null

/**
 * A layer calls this when a run is asked for, and what it returns when the run is due. A run can ask for the next one while it is
 * built, for example when a cleanup sets a new value each time. That ends after 50 runs of the same component. A chain of many
 * components, where each row sets the state of the next one, goes on.
 */
export function _nextRun(instance: object, component: Function): (run: () => void) => void {
  const chain = _chain ?? new Map<object, number>()
  const cause = process.env.NODE_ENV !== 'production' ? _devEvent() : undefined

  return (run) => {
    const times = (chain.get(instance) ?? 0) + 1
    if (times > 50) return tooOften(component)
    chain.set(instance, times)
    const outer = _chain
    _chain = chain
    if (process.env.NODE_ENV !== 'production') _devCause(cause)
    try {
      run()
    } finally {
      _chain = outer
      if (process.env.NODE_ENV !== 'production') _devCause(undefined)
    }
  }
}

function tooOften(component: Function): void {
  const why =
    process.env.NODE_ENV === 'production'
      ? ''
      : ' It sets state each time it runs or ends (in its body, onMount or a cleanup), so it never settles. ' +
        'Set the state only when the value differs.'
  _errorHandler(new Error(`[Pyreon] Stopped <${component.name || 'Anonymous'}> after 50 renders in a row.${why}`))
}

/**
 * Make an effect, a computed or a selector that a hook of the layer keeps in its slot: it belongs to the instance, not to the
 * run of the body that made it, and ends with the instance. One made under another owner, such as Solid's `createRoot`, ends
 * with that owner too.
 */
export function _forInstance<T extends { dispose(): void }>(instance: Instance, make: () => T): T {
  const scope = _currentScope()
  const inRun = scope !== null && scope === _runScope
  if (inRun) setCurrentScope(null)
  try {
    const made = make()
    instance.unmountCallbacks.push(() => made.dispose())

    return made
  } finally {
    if (inRun) setCurrentScope(scope)
  }
}

/**
 * The scope of an instance. Code that runs after the body (Solid's `onMount`, a `runWithOwner(getOwner(), …)` in a callback) has
 * no run to register with, so its effects, memos and cleanups belong here and end when the instance is removed. Made on first
 * use: most components never need it.
 */
export function _instanceScope(instance: Instance): EffectScope {
  if (!instance.scope) {
    const scope = (instance.scope = effectScope())
    instance.unmountCallbacks.push(() => scope.dispose())
  }

  return instance.scope
}

/** The owner a layer hands out in a body, as Solid's `getOwner()` does: it lives as long as the instance, a run is over sooner. */
export function _instanceOwner(instance: Instance): EffectScope | null {
  return _runScope !== null && _currentScope() === _runScope ? _instanceScope(instance) : getCurrentScope()
}

const ONCE: Record<string, string> = {
  react: 'useEffect(…, [])',
  preact: 'useEffect(…, [])',
  vue: 'onMounted()',
  solid: "onMount() of 'solid-js'",
  svelte: "onMount() of 'svelte'",
}

const _starts = /* @__PURE__ */ new WeakMap<object, { at: number; times: number; event?: WeakRef<object> }>()
const _warned = /* @__PURE__ */ new WeakSet<Function>()
let _cause: object | undefined

/**
 * Dev only: the event of the page or its window that is being handled now. The events of an `XMLHttpRequest` do not count: each
 * answer has a new one, so a loop of requests would look like the user's work.
 */
export function _devEvent(): object | undefined {
  const event = (globalThis as { event?: { target?: object | null } }).event

  return event?.target && ('nodeType' in event.target || event.target === globalThis) ? event : undefined
}

/** Dev only: the DOM event that asked for the runs that follow, if one did. */
export function _devCause(event: object | undefined): void {
  _cause = event
}

/**
 * Dev only: a run with `onMount` hooks begins. The 25th in a row says so, once per component. A pause of 900 ms ends the
 * row, so a clock that ticks once a second is silent, and so does a run the user asked for, by typing for example. An event counts once: it is still there in the microtasks
 * after its handler, where a loop goes on.
 */
export function _devCountStart(instance: object, component: Function): void {
  if (process.env.NODE_ENV === 'production') return
  const now = Date.now()
  const seen = _starts.get(instance)
  const event = _cause && seen?.event?.deref() !== _cause ? _cause : undefined
  if (!seen || event || now - seen.at > 900) {
    _starts.set(instance, { at: now, times: 0, ...(event ? { event: new WeakRef(event) } : {}) })

    return
  }
  seen.at = now
  if (++seen.times < 25 || _warned.has(component)) return
  _warned.add(component)
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] <${component.name || 'Anonymous'}>: onMount(), in its body or in a hook it uses, has started 25 times in a row, ` +
      `because it runs again after every run of the body. To run something once, use ${ONCE[_layerName()] ?? 'the hook of your framework'}.`,
  )
}

/**
 * Take the `onMount` and `onUnmount` hooks the body of a React or Preact component has just registered from the mount it is in:
 * they belong to this run, because its layer runs the body again without mounting the component again.
 */
export function _takeRunHooks(): LifecycleHooks | null {
  const hooks = _peekCurrentHooks()
  if (hooks === null || hooks === PENDING_HOOKS) return null
  const own = { ...hooks }
  hooks.mount = hooks.unmount = null

  return own
}

/** Run the body again: no mount is in progress, so the run has to collect its hooks itself. */
export function _hooksOfRun(body: () => void): LifecycleHooks | null {
  const outer = _peekCurrentHooks()
  setCurrentHooks(PENDING_HOOKS)
  try {
    body()

    return _takeRunHooks()
  } finally {
    setCurrentHooks(outer)
  }
}
