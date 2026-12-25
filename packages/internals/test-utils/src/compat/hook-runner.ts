import type { CompatEffect } from '@pyreon/runtime-dom/compat'
import { CompatInstance, renderBody } from '@pyreon/runtime-dom/compat'

/** One component instance without a tree: `run` renders it, as often as it is called. */
export function createHookRunner() {
  const ctx = new CompatInstance({} as never, () => null, {})
  ctx.scheduleRerender = () => {}

  return {
    ctx,
    /** How many effects of this kind the last render asked for. */
    effects: (when: CompatEffect['when']): number =>
      ctx.effects.filter((e) => e.when === when).length,
    run<T>(fn: () => T): T {
      ctx.effects = []

      return renderBody(fn, ctx, {}) as T
    },
  }
}

export const withHookCtx = <T>(fn: () => T): T => createHookRunner().run(fn)
