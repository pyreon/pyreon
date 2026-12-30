/** Counts what is read of signals, memos and stores. Unlike the list of what an effect follows, a server has it too. */
import { noteReadInBody } from './unseen'

let count = 0

export function noteRead(): void {
  count++
  if (process.env.NODE_ENV !== 'production') noteReadInBody()
}

/**
 * `read` as a function for the app, or for an expression of it: each call counts. Without that, a value that is known already would
 * look like one that never changes, and a server, which knows none, would send something else than the browser takes over.
 */
export const counted =
  <A extends unknown[], T>(read: (...args: A) => T) =>
  (...args: A): T => {
    noteRead()

    return read(...args)
  }

/** The same number before and after some code: it read nothing that can change. */
export const readCount = (): number => count
