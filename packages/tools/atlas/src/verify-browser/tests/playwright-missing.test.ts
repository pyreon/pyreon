/** `atlas verify-browser` when Playwright is not there, and when it is there and does not load. */
import { afterEach, describe, expect, it, vi } from 'vitest'

async function errorOf(message: string): Promise<Error> {
  vi.resetModules()
  vi.doMock('playwright-core', () => {
    throw new Error(message)
  })
  const { runBrowserVerify } = await import('../runner')

  return await runBrowserVerify({ cwd: '.' }).then(
    () => expect.unreachable('ran'),
    (error: Error) => error,
  )
}

afterEach(() => {
  vi.doUnmock('playwright-core')
  vi.resetModules()
})

describe('atlas verify-browser', () => {
  it('says how to install Playwright when it is not installed', async () => {
    const error = await errorOf("Cannot find package 'playwright-core' imported from /app/a.js")
    expect(error.message).toContain('bun add -D playwright-core')
    expect(error.cause).toBeInstanceOf(Error)
  })

  it('shows the error of a Playwright that does not load', async () => {
    const error = await errorOf('Playwright requires Node.js 20 or higher')
    expect(error.message).not.toContain('needs Playwright')
    expect((error.cause as Error).message).toBe('Playwright requires Node.js 20 or higher')
  })
})
