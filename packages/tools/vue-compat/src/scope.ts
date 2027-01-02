import { _disposeAll } from '@pyreon/reactivity/internal'
import { runInScope } from './current'

export interface EffectScopeCompat {
  /** Run a function within this scope. Returns undefined if scope is stopped. */
  run<T>(fn: () => T): T | undefined
  /** Stop the scope and dispose all collected effects/cleanups. */
  stop(): void
  /** Whether the scope is still active. */
  readonly active: boolean
}

/** In which order a scope ends what it has: its watchers, then the callbacks of `onScopeDispose()`, then the scopes in it. */
export const WATCHERS = 0
export const CALLBACKS = 1
export const SCOPES = 2

type Turn = typeof WATCHERS | typeof CALLBACKS | typeof SCOPES

export class Scope implements EffectScopeCompat {
  active = true
  private ends: [(() => void)[], (() => void)[], (() => void)[]] = [[], [], []]

  add(end: () => void, turn: Turn = WATCHERS): void {
    this.ends[turn].push(end)
  }

  run<T>(fn: () => T): T | undefined {
    return this.active ? runInScope(this, fn) : undefined
  }

  stop(): void {
    const { ends } = this
    this.active = false
    this.ends = [[], [], []]
    _disposeAll(ends.flat())
  }
}
