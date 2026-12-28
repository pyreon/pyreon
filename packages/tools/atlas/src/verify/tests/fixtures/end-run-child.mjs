/**
 * Child process for `end-run.test.ts`: a report on stdout, a long error on
 * stderr, and then what the rest of a run could do before the end:
 * `exits` calls `process.exit(0)`, `ends` has nothing left to do, `goes-on`
 * keeps the process open. `bare` is the control: written as usual, and ended
 * with `process.exit`.
 */
import { endRun, printNow } from '../../end-run.ts'

const [, , mode, size] = process.argv
const error = `Error: ${'x'.repeat(Number(size))}\nthe end of the error\n`
if (mode === 'bare') {
  process.stderr.write(error)
  process.exit(1)
}
process.stdout.write(`${'r'.repeat(mode === 'goes-on' ? Number(size) : 10)}\nthe end of the report\n`)
printNow(error)
endRun()
process.exitCode = 0
if (mode === 'exits') process.exit(0)
if (mode === 'goes-on') setInterval(() => {}, 60_000)
