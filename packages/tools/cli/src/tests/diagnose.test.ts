/** `diagnose()` in this process; `doctor-diagnose.test.ts` runs the command itself. */
import { Readable } from 'node:stream'
import { diagnoseError, formatDiagnosis } from '@pyreon/compiler/diagnose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { diagnose, readStdin } from '../diagnose'
import { stdoutToConsoleLog } from './stdout-to-console'

const KNOWN = 'props.when is not a function'

afterEach(() => vi.restoreAllMocks())

/** What `diagnose` prints and returns. */
async function answer(message: string, json = false): Promise<{ code: number; out: string[]; err: string[] }> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  log.mockClear()
  error.mockClear()
  stdoutToConsoleLog()
  const code = await diagnose(message, { json })

  return { code, out: log.mock.calls.map(([text]) => String(text)), err: error.mock.calls.map(([text]) => String(text)) }
}

describe('diagnose', () => {
  it('prints the diagnosis of a known message, however the log coloured it', async () => {
    const known = diagnoseError(KNOWN)!
    expect(await answer(KNOWN)).toEqual({ code: 0, out: [formatDiagnosis(known)], err: [] })
    const { code, out } = await answer(`\u001b[31mTypeError: props\u001b[0m.when is not\u202e a function\r\n    at x`, true)
    expect([code, JSON.parse(out[0]!)]).toEqual([0, expect.objectContaining({ found: true, cause: known.cause })])
    // This diagnosis quotes the name.
    const quoted = (name: string) => answer(`Refused to write event-handler attribute "${name}"`)
    expect(await quoted('on\u001b[1mclick')).toEqual(await quoted('onclick'))
  })

  it('returns 1 for an unknown message and says where to look', async () => {
    const text = await answer('nothing the catalog knows')
    expect(text).toEqual({ code: 1, out: [], err: [expect.stringContaining('pyreon.dev/docs/troubleshooting')] })
    const json = await answer('nothing the catalog knows', true)
    expect([json.code, json.err, JSON.parse(json.out[0]!)]).toEqual([1, [], { found: false, hint: text.err[0] }])
  })
})

it('readStdin puts the pieces of a log together before it reads the text', async () => {
  const text = 'started\nchybí účet\n'
  const bytes = Buffer.from(text)
  // Between the two bytes of the `í`.
  const cut = bytes.indexOf(Buffer.from('í')) + 1
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(Readable.from([bytes.subarray(0, cut), bytes.subarray(cut)]) as typeof process.stdin)
  expect(await readStdin()).toBe(text)
})
