import { onTestFinished, vi } from 'vitest'

/** What had become of an element's animations at one moment. */
export interface AnimationsOf {
  /** Their end was announced: every round, for a keyframe animation. */
  finished: Animation[]
  cancelled: Animation[]
  /** Still on their way. */
  open: Animation[]
}

/** What `a` animates. No `instanceof`: an iframe has classes of its own. */
export const targetOf = (a: Animation): Element | null => (a.effect as KeyframeEffect | null)?.target ?? null

/**
 * Notes every animation the runtime gets to see, and when it ends. So a test
 * can ask whether a callback came after the end of the animations. The clock
 * does not tell: an animation starts at the time of its frame, which under load
 * is well before the moment a test can note, and 200 ms then look like 150.
 *
 * One per test: a second one would wrap the first.
 * `roots` are the documents and shadow roots the runtime asks.
 */
export const watchAnimations = (roots: readonly DocumentOrShadowRoot[] = [document]) => {
  const states = new Map<Animation, keyof AnimationsOf>()
  for (const root of roots) {
    const ask = root.getAnimations.bind(root)
    const spy = vi.spyOn(root, 'getAnimations').mockImplementation(() => {
      const all = ask()
      for (const a of all) {
        if (states.has(a)) continue
        states.set(a, 'open')
        // Before the runtime's own reaction to the same promise: this one is the first.
        a.finished.then(
          () => states.set(a, 'finished'),
          () => states.set(a, 'cancelled'),
        )
      }

      return all
    })
    onTestFinished(() => spy.mockRestore())
  }

  return {
    /** The animations on `el` and inside it, as of now. */
    of: (el: Element): AnimationsOf => {
      const result: AnimationsOf = { finished: [], cancelled: [], open: [] }
      for (const [a, state] of states) {
        const target = targetOf(a)
        if (target && el.contains(target)) result[state].push(a)
      }

      return result
    },
  }
}
