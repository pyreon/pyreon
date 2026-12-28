import { stripVTControlCharacters } from 'node:util'
import { diagnoseError, formatDiagnosis } from '@pyreon/compiler/diagnose'
import { writeOut } from '@pyreon/ansi'

const UNKNOWN =
  'No known cause for this message. Run `pyreon doctor` to check the project, or search https://pyreon.dev/docs/troubleshooting for a part of the text. If Pyreon threw it, report it: https://github.com/pyreon/pyreon/issues'

/**
 * `message` without colours and other terminal control characters. A diagnosis can quote the message, and a log can hold
 * anything, so what is printed must not be able to move the cursor, retitle the window or reorder the text.
 */
function plainText(message: string): string {
  return (
    stripVTControlCharacters(message)
      .replace(/\r\n?/g, '\n')
      // C0 without tab and newline, DEL, C1, and the marks that change the direction of text.
      // oxlint-disable-next-line no-control-regex -- removing them is the point
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  )
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)

  return Buffer.concat(chunks).toString('utf8')
}

/** `pyreon doctor diagnose`: the catalog's answer for an error message. Returns 0 when it knows the cause, 1 when not. */
export async function diagnose(message: string, options: { json: boolean }): Promise<number> {
  const diagnosis = diagnoseError(plainText(message))
  if (options.json) {
    await writeOut(`${JSON.stringify(diagnosis === null ? { found: false, hint: UNKNOWN } : { found: true, ...diagnosis }, null, 2)}`)
  } else if (diagnosis === null) console.error(UNKNOWN)
  else await writeOut(formatDiagnosis(diagnosis))

  return diagnosis === null ? 1 : 0
}
