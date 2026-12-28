/**
 * `pyreon doctor diagnose` as a user runs it: the bin over the built `lib/`, under Node. Docs, changelogs and error texts
 * named the command before it existed, so a test of the function alone would not have been enough.
 */
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { diagnoseError, formatDiagnosis } from '@pyreon/compiler/diagnose'
import { hasBuiltLib } from '@pyreon/test-utils/built-lib'
import { describe, expect, it } from 'vitest'

const PKG = resolve(__dirname, '..', '..')
const built = hasBuiltLib(join(PKG, 'lib', 'index.js'), '`pyreon doctor diagnose`')
const KNOWN = 'props.when is not a function'

function run(args: string[], input = ''): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [join(PKG, 'bin', 'pyreon.js'), 'doctor', 'diagnose', ...args], { input, encoding: 'utf8', timeout: 30_000 })

  return { code: r.status, out: r.stdout, err: r.stderr }
}

describe.skipIf(!built)('pyreon doctor diagnose', () => {
  it('prints the text of the MCP tool for a known message', () => {
    const known = diagnoseError(KNOWN)
    if (known === null) throw new Error('the catalog lost the entry this test uses')
    expect(run([KNOWN])).toEqual({ code: 0, out: `${formatDiagnosis(known)}\n`, err: '' })
  })

  it('exits 1 for an unknown message, and says what to do', () => {
    const r = run(['nothing the catalog knows'])
    expect([r.code, r.out]).toEqual([1, ''])
    expect(r.err).toContain('pyreon.dev/docs/troubleshooting')
  })

  it('reads a log from standard input, colours included', () => {
    const r = run(['--json'], `started\n\u001b[31mTypeError: props\u001b[0m.when is not a function\n    at x\n`)
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ found: true, cause: diagnoseError(KNOWN)?.cause })
    expect(JSON.parse(run(['--json'], 'nothing').out)).toMatchObject({ found: false })
  })

  it('does not print terminal control characters back', () => {
    const quoted = run([`Refused to write event-handler attribute "on\u001b]0;title\u0007\u009b2Jclick\u0008\u202e"`])
    // oxlint-disable-next-line no-control-regex -- the characters under test
    expect(quoted.out + quoted.err).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e]/)
    expect([quoted.code, quoted.out.includes('onclick')]).toEqual([0, true])
  })

  it('refuses an empty message and an unknown flag', () => {
    expect(run([]).err).toContain('no error message')
    expect(run(['--jsno', KNOWN]).err).toContain("unknown argument '--jsno'")
    expect([run([]).code, run(['--jsno', KNOWN]).code]).toEqual([1, 1])
  })
})
