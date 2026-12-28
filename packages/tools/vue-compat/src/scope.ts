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

export class Scope implements EffectScopeCompat {
  active = true
  private ends: (() => void)[] = []

  add(end: () => void): void {
    this.ends.push(end)
  }

  run<T>(fn: () => T): T | undefined {
    return this.active ? runInScope(this, fn) : undefined
  }

  stop(): void {
    const { ends } = this
    this.active = false
    this.ends = []
    _disposeAll(ends)
  }
}
