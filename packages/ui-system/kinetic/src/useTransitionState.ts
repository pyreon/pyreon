import { createRef } from '@pyreon/core'
import { _keepErrorsIn } from '@pyreon/core/internal'
import { computed, runUntracked, signal, watch } from '@pyreon/reactivity'
import { showAccessorFrom } from './show-accessor'
import type { TransitionStage, TransitionStateResult } from './types'

export type UseTransitionState = (options: {
  show?: boolean | (() => boolean) | undefined
  appear?: boolean | undefined
}) => TransitionStateResult

const useTransitionState: UseTransitionState = (options) => {
  const appear = options.appear ?? false
  // NOT destructured: `options.show` may be a live getter (a caller passing
  // its own `props` straight through), so it is read per call, never once.
  const show = showAccessorFrom(options)
  const initialShow = show()
  // When appear=true and show starts true, mount the element (stage='entered')
  // but defer the enter animation until the ref is connected.
  const needsAppear = appear && initialShow
  const stage = signal<TransitionStage>(initialShow ? 'entered' : 'hidden')
  const elementRef = createRef<HTMLElement>()
  let isInitialMount = true
  // What is on its way out, or hidden, does not replace the page around it when it fails.
  let isOut = false
  _keepErrorsIn(() => isOut)
  let appearTriggered = false

  // Ref callback that triggers the appear animation once the element is wired
  const refCallback = (node: HTMLElement | null) => {
    elementRef.current = node
    if (node && needsAppear && !appearTriggered) {
      appearTriggered = true
      stage.set('entering')
    }
  }

  watch(
    show,
    (showVal) => {
      if (isInitialMount) {
        isInitialMount = false
        // appear case is handled by refCallback above
        return
      }
      isOut = !showVal

      // `show` is a computed boolean (`showAccessorFrom`), so each run after the
      // first is a change of it: to true only when the stage is hidden or
      // leaving, to false only when it is entering or entered.
      const currentStage = runUntracked(() => stage())
      if (showVal && (currentStage === 'hidden' || currentStage === 'leaving')) {
        stage.set('entering')
      } else {
        stage.set('leaving')
      }
    },
    { immediate: true },
  )

  const shouldMount = computed(() => stage() !== 'hidden')

  const complete = () => {
    const current = stage()
    if (current === 'entering') stage.set('entered')
    if (current === 'leaving') stage.set('hidden')
  }

  return {
    stage,
    ref: refCallback,
    // A computed, so it notifies only when the VERDICT changes. Renderers gate
    // their `<Show>` on it, and `appear` moves the stage `entered` → `entering`
    // from inside the element's own ref, while that `<Show>` is still mounting
    // it: a plain accessor re-ran the `<Show>` there for an unchanged `true`.
    shouldMount,
    complete,
  }
}

export default useTransitionState
