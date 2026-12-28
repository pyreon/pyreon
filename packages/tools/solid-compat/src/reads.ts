/** Counts what is read of signals, memos and stores. Unlike the list of what an effect follows, a server has it too. */
import { noteReadInBody } from './unseen'

let count = 0

export function noteRead(): void {
  count++
  if (process.env.NODE_ENV !== 'production') noteReadInBody()
}

/** The same number before and after some code: it read nothing that can change. */
export const readCount = (): number => count
