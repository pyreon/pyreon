/**
 * One queue for "after the page": the mode for Solid runs its effects here. Such an effect finds the page right: at the start
 * the content is in place, and in an update everything that shows the new value has been written. All of them run in the order
 * they came, before the call that caused them returns, and what they write is one update that follows them.
 *
 * An effect that belongs to a mount which failed never runs: the list of that mount is dropped, and what waits with it.
 */
import { batch } from '@pyreon/reactivity'
import { _errorHandler, _reportLater } from '@pyreon/reactivity/internal'
import { openOperation } from './on-mount'

type Run = () => void

/** What came during the open operation. It has one entry in the list of that operation. */
let joined: { list: Run[]; runs: Run[] } | null = null
let due: Run[] = []
let isBooked = false

/** Effects that start each other this often never come to rest. */
const LIMIT = 100_000

export function _afterPage(run: Run): void {
  const list = openOperation()
  if (!list) {
    due.push(run)
    book()

    return
  }
  if (joined?.list !== list) {
    const own = { list, runs: [] as Run[] }
    joined = own
    list.push(() => {
      if (joined === own) joined = null
      due.push(...own.runs)
      book()
    })
  }
  joined.runs.push(run)
}

/** At the end of the update, or now when none is running. */
function book(): void {
  if (isBooked) return
  isBooked = true
  _reportLater(runDue)
}

function runDue(): void {
  try {
    for (let round = 0; due.length > 0; round++) {
      const runs = due
      due = []
      if (round === LIMIT) return _errorHandler(new Error('[Pyreon] Effects keep starting each other. Look for one that sets a signal which it reads itself, and set it only when the value is another one.'))
      batch(() => {
        for (const run of runs) run()
      })
    }
  } finally {
    isBooked = false
  }
}
