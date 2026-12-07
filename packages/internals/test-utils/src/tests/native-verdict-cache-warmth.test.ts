import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isCold, verdictRecords } from '../../../../../scripts/native-verdict-cache-warmth'

/**
 * The warmth probe decides whether the required native job measures coverage
 * (warm cache) or runs the plain suite (cold). It counts NEW verdict records,
 * so what counts as a record and where the line sits are the contract.
 */
describe('native-verdict-cache-warmth', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  it('counts verdict records only: not tool probes, temp files, jars or sub-stores', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-warmth-'))
    dirs.push(dir)
    const record = `${'a'.repeat(64)}.json`
    writeFileSync(join(dir, record), '{}')
    writeFileSync(join(dir, `probe-${'b'.repeat(64)}.json`), '{}')
    writeFileSync(join(dir, `.${'c'.repeat(24)}.tmp`), '')
    writeFileSync(join(dir, 'kotlin-stubs-f4a9a74c5876e96bf407b666.jar'), '')
    mkdirSync(join(dir, 'kotlin-runtime'))
    expect([...verdictRecords(dir)]).toEqual([record])
  })

  it('reads a missing directory as an empty store', () => {
    expect(verdictRecords(join(tmpdir(), 'pyreon-warmth-does-not-exist')).size).toBe(0)
  })

  it('is cold from half the probes missing', () => {
    expect(isCold(0, 8)).toBe(false)
    expect(isCold(3, 8)).toBe(false)
    expect(isCold(4, 8)).toBe(true)
    expect(isCold(8, 8)).toBe(true)
    expect(() => isCold(0, 0)).toThrow(/at least one probe/)
  })
})
