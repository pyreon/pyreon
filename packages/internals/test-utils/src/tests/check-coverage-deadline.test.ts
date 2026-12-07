import { describe, expect, it } from 'vitest'
import {
  COVERAGE_EXIT_DEADLINE_ONLY,
  coverageExitCode,
  parseDeadlineMinutes,
} from '../../../../../scripts/check-coverage'

/**
 * `--deadline-minutes` is a BOUNDED ATTEMPT for the required native job
 * (`native-validate.yml`): when the only problem is a package running out of
 * time, the run exits 3 so the job can fall back to the plain test run. A PR
 * whose tests all pass must never go red because instrumentation was slow,
 * and nothing else may ever be laundered into that code.
 */
describe('check-coverage --deadline-minutes', () => {
  it('parses whole minutes and rejects anything else', () => {
    expect(parseDeadlineMinutes(undefined)).toBe(null)
    expect(parseDeadlineMinutes('--deadline-minutes=40')).toBe(2_400_000)
    for (const bad of ['', '0', '-5', '1.5', '40m', ' 40']) {
      expect(() => parseDeadlineMinutes(`--deadline-minutes=${bad}`)).toThrow(/positive whole number/)
    }
  })

  const timedOut = { timedOut: true }
  const failed = { timedOut: false }
  const base = { failingResults: false, otherFailures: false, bounded: true }

  it('is 0 when nothing failed', () => {
    expect(coverageExitCode({ ...base, problems: [] })).toBe(0)
  })

  it('is 3 only when every problem is a deadline, under the flag', () => {
    expect(coverageExitCode({ ...base, problems: [timedOut] })).toBe(COVERAGE_EXIT_DEADLINE_ONLY)
    expect(COVERAGE_EXIT_DEADLINE_ONLY).toBe(3)
  })

  it('stays 1 without the flag, so Coverage (Native) / (Full) still fail on a timeout', () => {
    expect(coverageExitCode({ ...base, bounded: false, problems: [timedOut] })).toBe(1)
  })

  it('stays 1 when anything other than a deadline failed', () => {
    expect(coverageExitCode({ ...base, problems: [timedOut, failed] })).toBe(1)
    expect(coverageExitCode({ ...base, problems: [failed] })).toBe(1)
    expect(coverageExitCode({ ...base, failingResults: true, problems: [timedOut] })).toBe(1)
    expect(coverageExitCode({ ...base, otherFailures: true, problems: [timedOut] })).toBe(1)
    expect(coverageExitCode({ ...base, failingResults: true, problems: [] })).toBe(1)
  })
})
