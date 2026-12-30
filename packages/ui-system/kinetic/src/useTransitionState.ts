import { createRef } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { type Followed, followShow } from './follow-show'
import { showAccessorFrom } from './show-accessor'
import type { TransitionStage, TransitionStateResult } from './types'

export type UseTransitionState = (options: {
  show?: boolean | (() => boolean) | undefined
  appear?: boolean | undefined
}) => TransitionStateResult

/**
 * For the components of kinetic. Their content rests while it leaves, so they say when it `isBuilt`. An element that an app
 * animates by hand with `useTransitionState` follows `stage()` meanwhile, and does not rest.
 */
export const transitionState = (options: Parameters<UseTransitionState>[0]): TransitionStateResult & Pick<Followed, 'isBuilt'> => {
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
  let appearTriggered = false

  // Ref callback that triggers the appear animation once the element is wired
  const refCallback = (node: HTMLElement | null) => {
    elementRef.current = node
    if (node && needsAppear && !appearTriggered) {
      appearTriggered = true
      stage.set('entering')
    }
  }

  const { isBuilt, hide } = followShow(show, stage)

  const shouldMount = computed(() => stage() !== 'hidden')

  const complete = () => {
    const current = stage()
    if (current === 'entering') stage.set('entered')
    if (current === 'leaving') hide()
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
    isBuilt,
  }
}

const useTransitionState: UseTransitionState = transitionState

export default useTransitionState
