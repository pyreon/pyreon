/**
 * One run of the body of a React, Preact or Vue component. Its layer runs the body again without a new mount. So what the body sets
 * up belongs to the run: an effect, and Pyreon's own hooks (`onMount`, `onUnmount`, and `useHead` or `useQuery`, which are made
 * of them).
 */
import { type LifecycleHooks, onMount, type Props, type VNode, type VNodeChild } from '@pyreon/core'
import { _compatProps, _devCountStart, _endParts, _hooksOfRun, _lendParts, type LastingPart, _nextParts, _showParts } from '@pyreon/core/compat'
import { _peekCurrentHooks } from '@pyreon/core/internal'
import { EffectScope, effectScope, getContextOwner, runUntracked } from '@pyreon/reactivity'
import {
  _asksOnly,
  _captureRun,
  _currentScope,
  _dropRun,
  _effectOwned,
  _errorHandler,
  _newRun,
  _releaseRun,
  _requestOwner,
  _t,
} from '@pyreon/reactivity/internal'
import { ANSWER, type CompatInstance } from './compat-instance'
import { endMounted, noop, runUnmountHooks } from './mount'
import { atOnce, enqueue, type Mounted } from './on-mount'

type Thrown = { err: unknown } | undefined

/**
 * What a body sets up: an effect, the cleanup of a listener, of an upload, of a stored value. It belongs to one run, or to a
 * value the layer keeps. The scope of the mount would hold it until the component goes, next to what every later run sets up.
 *
 * A computed goes to the scope around the body, as if this one were not there: it has no work to end, and a component can
 * hold on to one that an earlier run made (`useRef(computed(…))`).
 */
class BodyScope extends EffectScope {
  private readonly _around = _currentScope()

  constructor() {
    super()
    this._parent = getContextOwner()
  }

  override add(e: { dispose(): void } | (() => void), isComputed?: boolean): void {
    if (isComputed) this._around?.add(e, true)
    else super.add(e)
  }

  /** Run a body, or a part of one. What it reads is still read by the effect around it, but what it makes belongs here. */
  run<T>(body: () => T): T {
    // An effect goes to the scope that is current when it is made: this one, or that of a store which the body makes first.
    const inner = _t.n
    _t.n = null
    try {
      return this.runInScope(body)
    } finally {
      _t.n = inner
    }
  }
}

/** Make a value that outlives the run. What it sets up on the way ends with the scope it comes with. */
function outlive<T>(x: CompatInstance, make: () => T): { value: T; scope: BodyScope } {
  const scope = new BodyScope()
  let value!: T
  let error: Thrown
  const hooks = _hooksOfRun(() => {
    try {
      value = scope.run(make)
    } catch (err) {
      error = { err }
    }
  })
  if (error) {
    scope.dispose()
    runUnmountHooks(hooks && hooks.unmount, nameOf(x))
    throw (error as { err: unknown }).err
  }
  if (hooks?.mount || hooks?.unmount) startLater(x, scope, hooks)

  return { value, scope }
}

/** What holds a value that the layer keeps between the runs. */
export interface Keeper {
  scope?: EffectScope
}

/**
 * The first state, a memo, the object of a class. What it sets up on the way (an effect, a form, a query) ends with the
 * component, or when `keeper` gets another value and the content with that one is in place.
 */
export function keep<T>(x: CompatInstance, keeper: Keeper, make: () => T): T {
  if (_requestOwner()) return make()
  const { value, scope } = outlive(x, make)
  const { scope: last } = keeper
  if (last) {
    const { stops } = x
    x.stops = () => {
      stops?.()
      last.dispose()
    }
  } else if (scope._isDroppable()) return value
  else (x.keeps ??= []).push(() => keeper.scope?.dispose())
  keeper.scope = scope

  return value
}

/**
 * The first run of a body that may be a setup of Vue. If it gives back a function, that one renders from now on, and what the setup
 * made lasts until the component goes. Any other body runs again, so what this one made belongs to this run.
 */
export function setUp<T>(x: CompatInstance, body: () => T): T {
  if (_requestOwner()) return body()
  const thisRun = _currentScope() as BodyScope
  const { value, scope } = outlive(x, () => {
    const { _last, _lastWith, _lastOn } = thisRun
    Object.assign(_currentScope()!, { _last, _lastWith, _lastOn })

    return body()
  })
  const end = (): void => scope.dispose()
  if (typeof value === 'function') {
    const parts = x.lent.splice(0)
    scope.add(() => _endParts(parts))
    ;(x.keeps ??= []).push(end)
  } else thisRun.add(end)

  return value
}

/** The run is on the page, with its parts of Pyreon's hooks. What outlives the run starts. */
function startParts(x: CompatInstance): void {
  const { begins } = x
  x.begins = null
  _showParts(x)
  begins?.forEach((start) => start())
}

/** The hooks of Pyreon that a kept value has registered: they start with the content, and end with `scope`. */
function startLater(x: CompatInstance, scope: EffectScope, hooks: LifecycleHooks): void {
  let ended = false
  let stop = (): void => runUnmountHooks(hooks.unmount, nameOf(x))
  scope.add(() => {
    ended = true
    stop()
  })
  ;(x.begins ??= []).push(() => {
    if (ended) return
    stop = noop
    stop = begin(x, hooks)
    // One of them has taken the component off the page.
    if (ended) stop()
  })
}

/** Start hooks of Pyreon. Gives back how to end them. */
function begin(x: CompatInstance, { mount, unmount }: LifecycleHooks): () => void {
  const s = effectScope()
  s._parent = getContextOwner()
  const m: Mounted = { f: mount, u: unmount, s, n: nameOf(x) }
  atOnce(() => enqueue(m))

  return () => endMounted(m)
}

/** One run of a component the framework mounted: the props it read. */
interface OwnRun {
  props: Props
  read: Map<PropertyKey, unknown>
  /** The body is over: a prop read from now on is read by what it returned. */
  over: boolean
  /** Dev only: how many signals the body made. */
  signals: number
}

const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/** Dev only: run the body and count the `signal()`s it makes, for the warning in {@link follow}. */
function countSignals(own: OwnRun, body: () => VNodeChild): VNodeChild {
  const outer = _countSink.__pyreon_count__
  _countSink.__pyreon_count__ = (name, n) => {
    if (name === 'reactivity.signalCreate') own.signals++
    outer?.(name, n)
  }
  try {
    return body()
  } finally {
    if (outer) _countSink.__pyreon_count__ = outer
    else delete _countSink.__pyreon_count__
  }
}

function ownRun(props: Props): OwnRun {
  const own: OwnRun = {
    read: new Map(),
    over: false,
    signals: 0,
    props: new Proxy(_compatProps(props), {
      get(live, key) {
        const value: unknown = Reflect.get(live, key)
        if (!own.over) own.read.set(key, value)

        return value
      },
    }),
  }

  return own
}

/**
 * The body of a component the framework mounted has run and used no hook of the
 * layer. Its props are live, so a prop it read while it ran (`({ value }) => …`)
 * would keep the first value: another value runs the body again.
 */
function follow(x: CompatInstance, own: OwnRun): { dispose(): void } {
  // `style={{ color: color() }}` is compiled to a getter that makes a new object on each read. So the first look compares with
  // what the body read, but a getter whose next read differs again has not changed; every later look compares with the one before.
  let seen = own.read
  const makesNew = (key: PropertyKey, value: unknown): boolean => seen === own.read && !Object.is(Reflect.get(x.props, key), value)

  return runUntracked(() =>
    _effectOwned(() => {
      const now = new Map([...seen.keys()].map((key) => [key, Reflect.get(x.props, key) as unknown]))
      // Children that the body took apart are the same position with other children.
      const changed = [...now].filter(
        ([key, value]) => (value as { taken?: boolean } | null)?.taken || (!Object.is(seen.get(key), value) && !makesNew(key, value)),
      )
      seen = now
      if (!changed.length) return
      if (process.env.NODE_ENV !== 'production' && own.signals) {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon] A component read the prop "${String(changed[0]?.[0])}" in its body, and the prop has changed. The body ` +
            `runs again, so the signal() it made starts over. Read the prop in a function, like {() => props.value}, ` +
            `or keep the state in useState.`,
        )
      }
      x.scheduleRerender()
    }),
  )
}

/** What came of a run: what it threw, the effect that asks for the next one, and what the body made. A server has no such two. */
interface Ran {
  error: Thrown
  reads?: { dispose(): void }
  scope?: BodyScope
  parts?: LastingPart[]
}

/** Run `render`. A Pyreon signal it reads asks for another render. A run that is not shown (it threw, or waits) leaves nothing. */
function tracked(x: CompatInstance, render: () => VNodeChild): Ran {
  let error: Thrown
  const failed = (err: unknown): void => {
    if (!x.waits) error = { err }
  }
  if (_requestOwner()) {
    const made = _newRun()
    try {
      x.out = _captureRun(render, made)
      _releaseRun(made)
    } catch (err) {
      failed(err)
      _dropRun(made)
    }

    return { error }
  }
  const scope = new BodyScope()
  const parts = (x.lent = _lendParts(x, scope, (make) => outlive(x, make)))
  let ran = false
  const reads = runUntracked(() =>
    _effectOwned(() => {
      if (ran) return x.scheduleRerender()
      ran = true
      _asksOnly()
      try {
        x.out = scope.run(render)
      } catch (err) {
        failed(err)
        runUntracked(() => scope.dispose())
      }
    }),
  )

  return { error, reads, scope, parts }
}

/**
 * The next run, when it is shown, ends what this one made. Not the effect that asks for it: until then this run is on the page,
 * and for longer when the next one throws or waits.
 */
function hold(x: CompatInstance, { error, reads, scope, parts }: Ran): Thrown {
  if (reads) {
    // One that is not shown leaves the parts of the run on the page as they are.
    if (error || x.waits || x.kept) _endParts(parts!, x.parts)
    else _nextParts(x, parts!)
    x.track = {
      dispose() {
        reads.dispose()
        scope!.dispose()
      },
    }
  }

  return error
}

/** The run of a component the framework mounted: it gets its props live, and may be written for Pyreon. */
function runGiven(x: CompatInstance): Thrown {
  const own = ownRun(x.props)
  const frame = _peekCurrentHooks()
  const around = _currentScope()
  const registered = around?._effects?.length
  const render = (): VNodeChild => x.render(x, own.props)
  const ran = tracked(x, process.env.NODE_ENV === 'production' ? render : () => countSignals(own, render))
  own.over = true
  const { error, reads, scope, parts } = ran
  if (error || !x.given || !reads) return hold(x, ran)
  // It used no hook of the layer, so no signal runs its body again. If the body set
  // something up (an effect, a form, a query), it runs once, as Pyreon's own do: a second
  // run would lose that. What it made lives until it goes or its parent renders it anew.
  reads.dispose()
  const isSetUp =
    scope!._effects || parts!.some((part) => part.whole) || frame !== _peekCurrentHooks() || registered !== around?._effects?.length
  // Its hooks stay with the mount.
  if (parts!.length) onMount(() => startParts(x))

  return hold(x, { ...ran, reads: isSetUp ? reads : follow(x, own) })
}

/** Run the body: `x.out` is what it gave. Gives back what it threw. */
export function run(x: CompatInstance): Thrown {
  const { track, wait } = x
  x.wait = undefined
  x.effects = []
  if (x.asked.some((state) => state !== ANSWER)) x.asks &&= []
  x.asked = []
  x.kept = x.waits = false
  // A copy per render, as the original has: closures keep the props they saw.
  // Below a Pyreon component `props` has live getters: this read is tracked.
  const error = x.given ? runGiven(x) : hold(x, tracked(x, () => x.render(x, { ...x.props })))
  // After the body: when that one waits as well, the fallback stays.
  wait?.()
  if (x.kept && track) {
    x.track?.dispose()
    x.track = track
  } else if ((error || x.waits) && x.shown === undefined) {
    // The run on the page goes on, with its effects, until another one is shown.
    x.shown = track
  } else {
    track?.dispose()
    if (!error && !x.waits) {
      x.shown?.dispose()
      x.shown = undefined
    }
  }

  return error
}

/** The name of the component, for messages. */
export function nameOf(x: CompatInstance): string {
  // The renderer mounts the first one of a tree itself, and its slot has no element. In development a layer says which one it is.
  const type = x.type ?? (x.slot.v as VNode | null)?.type

  return (typeof type === 'function' && type.name) || 'Component'
}

/**
 * The body has run, and `hooks` are those of Pyreon in it. They start once its content is in place. A body that threw, or waits
 * for `use(promise)`, has none, and the next one registers them again: what this one has set up ends here.
 */
export function endRun(x: CompatInstance, hooks: LifecycleHooks | null, failed = false): void {
  if (failed || x.waits) {
    // An effect of the layer that it asked for has not run: the next body asks for it again.
    for (const effect of x.effects) effect.deps = undefined
    x.effects = []
    runUnmountHooks(hooks && hooks.unmount, nameOf(x))
  } else if (!x.kept) {
    // A layout effect of a child can ask for this run (`flushSync`) before the hooks of the one before it start: they only end.
    runUnmountHooks(x.starts?.unmount ?? null, nameOf(x))
    x.starts = hooks
  }
}

/** The component goes. A run whose content came in the same pass has not started its hooks: they only end. */
export function endHooks(x: CompatInstance): void {
  const { starts } = x
  x.starts = undefined
  runUnmountHooks(starts?.unmount ?? null, nameOf(x))
  _endParts([...x.parts, ...(x.nextParts ?? [])])
}

/** The subtree is in place: what the hooks of Pyreon set up in the last run ends, then those of kept values and of this run start. */
export function startHooks(x: CompatInstance): void {
  const { starts, stops } = x
  if (starts === undefined) return
  x.starts = undefined
  x.stops = null
  stops?.()
  startParts(x)
  if (!starts) return
  if (process.env.NODE_ENV !== 'production' && starts.mount && x.type) _devCountStart(x, x.type)
  const stop = begin(x, starts)
  // A hook can take its own component off the page.
  if (x.dead) stop()
  else x.stops = stop
}

/** On a server the output of a body that waits is the promise of the next one: this is that one. */
export function runAgain(x: CompatInstance): VNodeChild {
  x.waits = false
  let out: VNodeChild
  const hooks = _hooksOfRun(() => {
    try {
      out = x.render(x, { ...x.props })
    } catch (err) {
      if (!x.waits) throw err
      out = x.out
    }
  })
  if (x.waits) endRun(x, hooks)

  return out
}

/** How often each component has rendered by itself since the flush began. */
const renders = new Map<CompatInstance, number>()

/** The flush is over. */
export const forgetRenders = (): void => renders.clear()

/** Whether `x` asked for a render so often that it will not come to rest. */
export function isEndless(x: CompatInstance): boolean {
  // Vue has the higher limit.
  const most = x.turn ? 100 : 50
  const count = (renders.get(x) ?? 0) + 1
  renders.set(x, count)
  if (count <= most) return false
  const who = process.env.NODE_ENV === 'production' ? 'a component' : `<${nameOf(x)}>`
  const why =
    process.env.NODE_ENV === 'production'
      ? ''
      : ' It sets state every time it renders (in its body, a ref or a layout effect), so it never settles. ' +
        'Set the state only when the value differs.'
  _errorHandler(new Error(`[Pyreon] Stopped ${who} after ${most} renders in a row.${why}`))

  return true
}
