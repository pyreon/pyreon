import type { Ref } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import type { Followed } from './follow-show'
import type { TransitionStage } from './types'

/**
 * A ref for the element that is animated, and the stage it is in.
 *
 * What was shown first and then closed is not on the page. Opening it again
 * sets the stage to `entering`, and on that change `<Show>` mounts the element
 * and the animation begins: in which order, nobody can say. So the element
 * enters when it is there, and stays `hidden` for the animation until then.
 */
export const animatedElement = <T extends HTMLElement>(
  stage: () => TransitionStage,
  isBuilt: Followed['isBuilt'],
): { ref: Ref<T>; stage: () => TransitionStage } => {
  const element = signal<T | null>(null)

  return {
    ref: {
      get current() {
        return element.peek()
      },
      set current(node) {
        if (node) isBuilt()
        element.set(node)
      },
    },
    stage: computed(() => {
      const now = stage()

      return now === 'entering' && !element() ? 'hidden' : now
    }),
  }
}
