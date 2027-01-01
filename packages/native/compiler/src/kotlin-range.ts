/**
 * The ranges a count loop runs over on Kotlin, and the lengths. `until` and `..` are empty when the end is below the start,
 * as the loop on the web is. A bound that is a fraction or not a number (`i <= n / 2`, `total / size` with two zeros) is
 * turned into a whole one when the app runs (PyreonSlice.kt). Twin of swift-range.ts.
 */

import type { CountLoop } from './swift-range'

/** What `for (i in …)` counts through. */
export function kotlinCountLoop({ from, to, inclusive, down, step }: CountLoop): string {
  const start = from.isFraction === true ? `pyreonFirstTurn(${from.text}${down ? ', down = true' : ''})` : from.text
  const by = step === undefined ? '' : ` step ${step}`
  if (to.isFraction === true) {
    const last = `pyreonLastTurn(${to.text}, inclusive = ${inclusive}${down ? ', down = true' : ''})`

    return `${start}${down ? ' downTo ' : '..'}${last}${by}`
  }
  // `downTo` takes its end: `i > n` ends with `n + 1`.
  if (down) return `${start} downTo ${inclusive ? to.text : `(${to.text} + 1)`}${by}`

  return `${start}${inclusive ? '..' : ' until '}${to.text}${by}`
}
