/** The effects of the compat layers: when each runs, and whom an error in one is told. */
import { dispatchToErrorBoundary } from '@pyreon/core/internal'
import { type EffectScope, runWithContextOwner } from '@pyreon/reactivity'
import { _errorHandler } from '@pyreon/reactivity/internal'
import type { CompatInstance } from './compat-instance'

type Cleanup = () => void

/** When an effect runs: before the layout effects, after the DOM, or after paint. */
export const INSERTION = 0
export const LAYOUT = 1
export const PASSIVE = 2

export interface CompatEffect {
  when: 0 | 1 | 2
  fn: () => unknown
  /** What the last body that asked for it gave: the same again asks for nothing. */
  deps?: readonly unknown[] | undefined
  cleanup?: EffectCleanup | undefined
  /** The component that owns it: a throw goes to that component's error boundary. */
  owner: CompatInstance | null
  /** Without a component, for the ref of an element: whose content it is. A throw goes to the boundary around that. */
  at?: EffectScope | null
}

/** `last`: it is not called before the effect runs again, only when the effect goes. */
type EffectCleanup = Cleanup & { last?: true }

/** What waits for the end of the pass, by when it runs. */
export const queues: [CompatEffect[], CompatEffect[], CompatEffect[]] = [[], [], []]

/** An error of a component, or of content at `at`: to the boundary above it. */
export function fail(x: CompatInstance | null, err: unknown, at: EffectScope | null = x && x.slot.o): void {
  const dispatch = (): boolean => dispatchToErrorBoundary(err)
  // A boundary reports what it takes; the rest goes where uncaught errors go.
  if (!(x?.above ? x.above(err) : runWithContextOwner(at, dispatch))) _errorHandler(err)
}

/** Every cleanup first, then every effect: children before parents, as queued. */
export function runQueue(when: 0 | 1 | 2): void {
  const list = queues[when].splice(0)
  for (const e of list) if (!e.cleanup?.last) endEffect(e)
  for (const e of list) {
    if (e.owner?.dead) continue
    try {
      const cleanup = e.fn()
      e.cleanup = typeof cleanup === 'function' ? (cleanup as Cleanup) : undefined
    } catch (err) {
      fail(e.owner, err, e.at)
    }
  }
}

/** Run an effect's cleanup, once. */
export function endEffect(e: CompatEffect): void {
  const { cleanup } = e
  e.cleanup = undefined
  try {
    cleanup?.()
  } catch (err) {
    fail(e.owner, err, e.at)
  }
}
