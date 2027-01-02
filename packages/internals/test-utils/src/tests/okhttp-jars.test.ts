// The OkHttp jars that the Kotlin tests run with are downloaded in CI. What arrives is code that runs there, so a file
// gets the name that the tests look for only when its sha256 is the pinned one.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPinned } from '../../../../native/runtime-kotlin/scripts/okhttp-jars'

const PINNED = 'the pinned jar'
const SHA256 = createHash('sha256').update(PINNED).digest('hex')

describe('fetchPinned', () => {
  let dir: string
  const kept = () => join(dir, 'okhttp-4.12.0')
  const target = () => join(kept(), 'okhttp.jar')
  /** `curl` reads a `file:` address too, so these run the real one without a network. */
  const served = (content: string) => {
    const path = join(dir, 'served.jar')
    writeFileSync(path, content)
    return pathToFileURL(path).href
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'okhttp-jars-'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps a file with the pinned sum, under its name and no other', () => {
    expect(fetchPinned(served(PINNED), SHA256, target())).toBe(true)
    expect(readFileSync(target(), 'utf8')).toBe(PINNED)
    expect(readdirSync(kept())).toEqual(['okhttp.jar'])
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('deletes a file with another sum, and nothing gets the name', () => {
    const url = served('another jar')
    expect(fetchPinned(url, SHA256, target())).toBe(false)
    expect(readdirSync(kept())).toEqual([])
    expect(console.warn).toHaveBeenCalledWith(`[okhttp-jars] wrong sha256: ${url}`)
  })

  it('a file with another sum does not take the place of one that is there', () => {
    fetchPinned(served(PINNED), SHA256, target())
    expect(fetchPinned(served('another jar'), SHA256, target())).toBe(false)
    expect(readFileSync(target(), 'utf8')).toBe(PINNED)
  })

  it('says why there is no file when curl ends with an error', () => {
    const url = pathToFileURL(join(dir, 'not-there.jar')).href
    expect(fetchPinned(url, SHA256, target())).toBe(false)
    expect(existsSync(target())).toBe(false)
    expect(readdirSync(kept())).toEqual([])
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(url))
  })
})
