// @vitest-environment node
/**
 * An app without `useBlocker` does not carry the code that asks before the page
 * is left (`beforeunload`): the router ends a blocker through a function that
 * the blocker brings.
 */
import { build } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A build takes it from here, and an app is built for production.
beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'))
afterEach(() => void vi.unstubAllEnvs())

const ENTRY = '\0entry'

/** The code of an app with this entry, made from the source files. */
async function bundle(entry: string): Promise<string> {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    root: import.meta.dirname,
    resolve: { conditions: ['bun', 'browser', 'module', 'import'] },
    plugins: [{ name: 'entry', resolveId: (id) => (id === ENTRY ? id : null), load: (id) => (id === ENTRY ? entry : null) }],
    build: { write: false, rolldownOptions: { input: ENTRY, preserveEntrySignatures: 'strict' } },
  })

  return [built].flat().flatMap((one) => ('output' in one ? one.output : [])).map((file) => (file.type === 'chunk' ? file.code : '')).join('\n')
}

const ROUTER = "import { createRouter, Link, RouterProvider, RouterView } from '../index'\nexport const all = [createRouter([]), Link, RouterProvider, RouterView]\n"

describe('the code that asks before the page is left', () => {
  it('is not in an app without a blocker', async () => {
    const code = await bundle(ROUTER)

    expect(code.includes('popstate')).toBe(true)
    expect(code.includes('beforeunload')).toBe(false)
  })

  it('comes with useBlocker', async () => {
    expect((await bundle(`${ROUTER}export { useBlocker } from '../index'\n`)).includes('beforeunload')).toBe(true)
  })
})
