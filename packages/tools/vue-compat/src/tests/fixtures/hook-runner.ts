import { flushCompat } from '@pyreon/runtime-dom/compat'
import { createApp, ref } from '../../index'

/**
 * A component with `fn` as its body. The first `run()` mounts it, each later
 * one renders it again, and `end()` removes it. `renders()` counts its renders.
 */
export function createHookRunner<T>(fn: () => T): { run: () => T; end: () => void; renders: () => number } {
  const turn = ref(0)
  let result!: T
  let count = 0
  let unmount: (() => void) | undefined
  const Body = () => {
    void turn.value
    count++
    result = fn()

    return null
  }

  return {
    run() {
      if (unmount) {
        turn.value++
        flushCompat()
      } else unmount = createApp(Body).mount(document.createElement('div'))

      return result
    },
    end: () => unmount?.(),
    renders: () => count,
  }
}

/** What `fn` returns as the body of a component. */
export const withHookCtx = <T>(fn: () => T): T => createHookRunner(fn).run()
