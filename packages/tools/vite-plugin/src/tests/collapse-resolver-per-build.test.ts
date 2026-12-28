import { beforeEach, describe, expect, it, vi } from 'vitest'

// One plugin instance serves every build of `vite build --watch`, and each of
// them has a collapse resolver (a Vite server) of its own. The resolver is a
// stub here; two builds with the real one are in rocketstyle-collapse.test.ts.
const servers = { started: 0, open: 0, isBroken: false, ready: Promise.resolve() }

vi.mock('../rocketstyle-collapse', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../rocketstyle-collapse')>()),
  createCollapseResolver: async () => {
    servers.started++
    if (servers.isBroken) throw new Error('did not start')
    await servers.ready
    servers.open++

    return {
      resolve: async () => null,
      unavailable: () => null,
      dispose: async () => {
        servers.open--
      },
    }
  },
}))

const { default: pyreon } = await import('../index')

const SRC = `
import { Button } from '@pyreon/ui-components'
export const Save = () => <Button state="primary" size="medium">Save</Button>`

function start() {
  const plugin = pyreon({ collapse: true })
  const call = (hook: unknown, ...args: unknown[]): Promise<unknown> =>
    (hook as (...args: unknown[]) => Promise<unknown>).call({ warn() {}, info() {}, resolve: async () => null }, ...args)
  call(plugin.config, { root: '/app' }, { command: 'build' })

  return {
    transform: () => call(plugin.transform, SRC, '/app/src/Save.tsx', { ssr: false }),
    close: () => call(plugin.closeBundle),
  }
}

describe('pyreon({ collapse }) — every build has a resolver of its own', () => {
  beforeEach(() => {
    Object.assign(servers, { started: 0, open: 0, isBroken: false, ready: Promise.resolve() })
  })

  it('closes one that was still starting when the build ended', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    servers.ready = promise
    const build = start()
    const transformed = build.transform()
    await vi.waitFor(() => expect(servers.started).toBe(1))

    const closed = build.close()
    resolve()
    await Promise.all([transformed, closed])
    expect(servers.open).toBe(0)
  })

  it('starts one for the next build after one that did not start', async () => {
    const build = start()
    servers.isBroken = true
    await build.transform()
    await build.close()

    servers.isBroken = false
    await build.transform()
    expect(servers).toMatchObject({ started: 2, open: 1 })
    await build.close()
    expect(servers.open).toBe(0)
  })
})
