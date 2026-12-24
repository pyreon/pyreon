/**
 * One run of the body of a React or Preact component. Its layer runs the body again without a new mount. So what the body sets
 * up belongs to the run: an effect, and Pyreon's own hooks (`onMount`, `onUnmount`, and `useHead` or `useQuery`, which are made
 * of them).
 */
import type { LifecycleHooks, Props, VNode, VNodeChild } from '@pyreon/core'
import { _compatProps, _devCountStart } from '@pyreon/core/compat'
import { _peekCurrentHooks } from '@pyreon/core/internal'
import { effectScope, runUntracked } from '@pyreon/reactivity'
import {
  _captureRun,
  _currentScope,
  _disposeAll,
  _effectOwned,
  _releaseRun,
  _requestOwner,
  type RunCapture,
} from '@pyreon/reactivity/internal'
import { ANSWER, type CompatInstance } from './compat-instance'
import { runMountHooks, runUnmountHooks } from './mount'

/** One run of a component the framework mounted: what its body made, and the props it read. */
interface OwnRun extends RunCapture {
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
    inner: null,
    cleanups: null,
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

/** End what a run has set up, though a signal it read still asks for the next one. */
function endMade(made: RunCapture): void {
  const ends = [...(made.inner ?? []), ...(made.cleanups ?? [])]
  made.inner = made.cleanups = null
  runUntracked(() => _disposeAll(ends))
}

/**
 * Run `render`; a Pyreon signal it reads asks for another render. Gives back what it threw. What the body made is in `made` and
 * belongs to the effect of this run, so the next run ends it. A run that is not shown (it threw, or waits) ends it here.
 */
function tracked(x: CompatInstance, render: () => VNodeChild, made: RunCapture): { err: unknown } | undefined {
  let error: { err: unknown } | undefined
  let ran = false
  const body = (): void => {
    if (ran) return x.scheduleRerender()
    ran = true
    try {
      x.out = _captureRun(render, made)
    } catch (err) {
      if (!x.waits) error = { err }
      endMade(made)
    }
    if (!x.given) _releaseRun(made)
  }
  if (_requestOwner()) body()
  else x.track = runUntracked(() => _effectOwned(body))

  return error
}

/** The run of a component the framework mounted: it gets its props live, and may be written for Pyreon. */
function runGiven(x: CompatInstance): { err: unknown } | undefined {
  const own = ownRun(x.props)
  const frame = _peekCurrentHooks()
  const scope = _currentScope()
  const registered = scope?._effects?.length
  const render = (): VNodeChild => x.render(x, own.props)
  const error = tracked(x, process.env.NODE_ENV === 'production' ? render : () => countSignals(own, render), own)
  own.over = true
  // On the server the request owns it.
  if (error || !x.given || !x.track) {
    _releaseRun(own)

    return error
  }
  // It used no hook of the layer, so no signal runs its body again. If the body set
  // something up (an effect, a form, a query), it runs once, as Pyreon's own do: a second
  // run would lose that. What it made lives until it goes or its parent renders it anew.
  x.track.dispose()
  const made = [...(own.inner ?? []), ...(own.cleanups ?? [])]
  const setUp = made.length || frame !== _peekCurrentHooks() || registered !== scope?._effects?.length
  x.track = setUp ? { dispose: () => _disposeAll(made) } : follow(x, own)

  return undefined
}

/** Run the body: `x.out` is what it gave. Gives back what it threw. */
export function run(x: CompatInstance): { err: unknown } | undefined {
  const { track, wait } = x
  x.wait = undefined
  x.effects = []
  if (x.asked.some((state) => state !== ANSWER)) x.asks &&= []
  x.asked = []
  x.kept = x.waits = false
  // A copy per render, as the original has: closures keep the props they saw.
  // Below a Pyreon component `props` has live getters: this read is tracked.
  const error = x.given
    ? runGiven(x)
    : tracked(x, () => x.render(x, { ...x.props }), { inner: null, cleanups: null })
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

function nameOf(x: CompatInstance): string {
  const type = (x.slot.v as VNode | null)?.type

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
  } else if (!x.kept) x.starts = hooks
}

/** The subtree is in place: what the hooks of Pyreon set up in the last run ends, then those of this run start. */
export function startHooks(x: CompatInstance): void {
  const { starts, stops } = x
  if (starts === undefined) return
  x.starts = undefined
  x.stops = null
  stops?.()
  if (!starts) return
  const name = nameOf(x)
  const scope = effectScope()
  if (process.env.NODE_ENV !== 'production' && starts.mount && x.type) _devCountStart(x, x.type)
  const ends = starts.mount && runMountHooks(starts.mount, scope, name)
  const stop = (): void => {
    scope.dispose()
    runUnmountHooks(starts.unmount, name)
    runUnmountHooks(ends, name)
  }
  // A hook can take its own component off the page.
  if (x.dead) stop()
  else x.stops = stop
}
