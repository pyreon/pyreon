import { onUnmount } from '@pyreon/core'
import { _keepErrorsIn } from '@pyreon/core/internal'
import { type Signal, watch } from '@pyreon/reactivity'
import { _b, _contentOf, _endRest, _rest, _wake, type Owner, type QueuedEffect } from '@pyreon/reactivity/internal'
import type { TransitionStage } from './types'

/** What the effect that follows `show` knows of the content: nothing in it runs from the start of a leave to its end. */
export interface Followed {
  /** Called while the content is built. */
  isBuilt: () => void
  /** The leave is over: `hidden`, and content that goes then has rested until it is gone. */
  hide: () => void
}

/** Moves `stage` when `show` changes. The first run only notes the start: an `appear` begins when the element is there. */
export const followShow = (show: () => boolean, stage: Signal<TransitionStage>): Followed => {
  let decider: QueuedEffect | undefined
  let content: Owner | null = null
  // Content that was hidden at the start is always on the page, so it does not rest. What fails in it while it is out of
  // view does not replace the page around it.
  let isOut = false
  _keepErrorsIn(() => isOut)

  watch(
    show,
    (isShown) => {
      if (!decider) {
        decider = _b.o as QueuedEffect
        return
      }
      isOut = !isShown

      // `show` is a computed boolean (`showAccessorFrom`), so each run after the
      // first is a change of it: to true only when the stage is hidden or
      // leaving, to false only when it is entering or entered.
      ;(isShown ? _wake : _rest)(content)
      stage.set(isShown ? 'entering' : 'leaving')
    },
    { immediate: true },
  )
  onUnmount(() => void _endRest(content))

  return {
    isBuilt: () => {
      content = _contentOf(decider!)
    },
    hide: () => _endRest(content, () => stage.set('hidden')),
  }
}
