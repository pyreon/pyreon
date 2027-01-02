/**
 * The ranges a count loop runs over on Kotlin, and the lengths. `until` and `..` are empty when the end is below the start,
 * as the loop on the web is. A bound that is a fraction or not a number (`i <= n / 2`, `total / size` with two zeros) is
 * turned into a whole one when the app runs (PyreonSlice.kt). Twin of swift-range.ts.
 */

import { kotlinElvisOperand } from './coalesce-operand'
import type { CountLoop } from './swift-range'

/**
 * A bound that something follows. A choice is an `if` in Kotlin, and its `else` runs on: `if (on) 1L else 0L until 4L` is
 * a number or the range `0L until 4L`. In parentheses it ends where it does on the web.
 */
const closed = (text: string): string => kotlinElvisOperand(text, 'left')

/** What `for (i in …)` counts through. */
export function kotlinCountLoop({ from, to, inclusive, down, step }: CountLoop): string {
  const start = from.isFraction === true ? `pyreonFirstTurn(${from.text}${down ? ', down = true' : ''})` : closed(from.text)
  const by = step === undefined ? '' : ` step ${step}`
  if (to.isFraction === true) {
    const last = `pyreonLastTurn(${to.text}, inclusive = ${inclusive}${down ? ', down = true' : ''})`

    return `${start}${down ? ' downTo ' : '..'}${last}${by}`
  }
  // `downTo` takes its end: `i > n` ends with `n + 1`.
  if (down && !inclusive) return `${start} downTo (${closed(to.text)} + 1)${by}`
  const end = step === undefined ? to.text : closed(to.text)

  return `${start}${down ? ' downTo ' : inclusive ? '..' : ' until '}${end}${by}`
}
