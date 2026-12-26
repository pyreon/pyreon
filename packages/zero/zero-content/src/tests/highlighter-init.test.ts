/**
 * The shared highlighter while it initializes: a failed init is not kept, an
 * init for older options does not replace the one for the current options, and
 * a replaced highlighter is disposed after the pages that waited for it.
 */
import type { Highlighter } from 'shiki'
import { afterEach, describe, expect, it, vi } from 'vitest'

const createHighlighter = vi.hoisted(() => vi.fn<() => Promise<Highlighter>>())
vi.mock('shiki', () => ({ createHighlighter, isPlainLang: () => false, isSpecialLang: () => false }))

const { _resetHighlighterForTesting, getHighlighter } = await import('../pipeline/highlighter')

const instance = (): Highlighter => ({ dispose: vi.fn() }) as unknown as Highlighter

afterEach(() => {
  _resetHighlighterForTesting()
  createHighlighter.mockReset()
})

describe('getHighlighter — an init that fails', () => {
  it('rejects for the calls that share it, and the next call initializes again', async () => {
    const working = instance()
    createHighlighter.mockRejectedValueOnce(new Error('too many open files')).mockResolvedValue(working)
    const failed = await Promise.allSettled([getHighlighter(), getHighlighter()])
    expect(failed.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(createHighlighter).toHaveBeenCalledTimes(1)

    expect(await getHighlighter()).toBe(working)
    expect(await getHighlighter()).toBe(working)
    expect(createHighlighter).toHaveBeenCalledTimes(2)
  })
})

describe('getHighlighter — two inits at the same time', () => {
  it.each(['first', 'last'])('keeps the one for the current options when the older one finishes %s', async (order) => {
    const [older, current] = [instance(), instance()]
    const finish: Array<(h: Highlighter) => void> = []
    createHighlighter.mockImplementation(() => new Promise((resolve) => finish.push(resolve)))
    const currentOptions = { langs: ['rust'] }
    const before = getHighlighter()
    const disposedAtUse = before.then((h) => vi.mocked(h.dispose).mock.calls.length)
    const after = getHighlighter(currentOptions)

    if (order === 'last') finish[1]!(current)
    finish[0]!(older)
    expect(await before).toBe(older)
    const asked = getHighlighter(currentOptions)
    finish[1]!(current)
    expect(await asked).toBe(current)
    expect(await after).toBe(current)
    expect(await getHighlighter(currentOptions)).toBe(current)
    expect(createHighlighter).toHaveBeenCalledTimes(2)

    expect(await disposedAtUse, 'a page that waited for it can use it').toBe(0)
    await vi.waitFor(() => expect(older.dispose).toHaveBeenCalledTimes(1))
    expect(current.dispose).not.toHaveBeenCalled()
  })
})
