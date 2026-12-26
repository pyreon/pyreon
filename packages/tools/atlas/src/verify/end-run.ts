/**
 * How a run ends on an error nobody handles: the whole error, and exit code 1.
 *
 * A pipe takes 64 KiB at once. What `process.stderr` could not hand over goes
 * out later, and `process.exit` drops it (#4799). `exitAfterFlush` waits, but
 * the rest of the run goes on until then: it can end by itself or call
 * `process.exit(0)`, and then the code is wrong and the error cut off. So the
 * error is written synchronously, and the code is set when the process ends,
 * whoever ends it.
 */
import fs from 'node:fs'
import { exitAfterFlush } from '@pyreon/ansi'

/** A reader that takes nothing for so long is not coming back. */
const PATIENCE_MS = 30_000

/** Print to stderr, and return when all of it is out. */
export function printNow(text: string): void {
  let rest = Buffer.from(text)
  let waitingSince = Date.now()
  while (rest.length > 0) {
    try {
      rest = rest.subarray(fs.writeSync(2, rest))
      waitingSince = Date.now()
    } catch (error) {
      const isFull = (error as NodeJS.ErrnoException).code === 'EAGAIN'
      // Whatever else it is, such as a closed pipe, nobody reads this any more.
      if (!isFull || Date.now() - waitingSince > PATIENCE_MS) return
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
    }
  }
}

let isEnding = false

/** End the run with exit code 1. A report that is still on its way to stdout is waited for. */
export function endRun(): void {
  if (isEnding) return
  isEnding = true
  process.on('exit', () => {
    process.exitCode = 1
  })
  void exitAfterFlush(1)
}
