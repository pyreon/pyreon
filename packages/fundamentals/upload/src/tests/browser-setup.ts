// Runs around every `*.browser.test.*` file of this package (`setupFiles` in `vitest.browser.config.ts`).
//
// All the files share the one stateful server of `test-server.ts`, so two rules hold for every file and every test:
// - one file at a time: the file claims the server for its whole run, and fails at once (naming the holder) if another file
//   already holds it, instead of corrupting that file's counters and gates and failing later on a timeout;
// - a test releases what it opened: after each test, every request it sent must be closed on the server. A request still open
//   fails THAT test, with its method and URL, instead of timing out whichever test waits for quiet next.
import { afterAll, afterEach, beforeAll, expect } from 'vitest'

interface Open {
  active: number
  open: string[]
}

const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`
const openRequests = async (): Promise<Open> => (await fetch('/__u/active', { signal: AbortSignal.timeout(30_000) })).json() as Promise<Open>

/** Waits on the server's own list of open requests, so it ends as soon as the last one closes. */
async function drain(ms = 15_000): Promise<void> {
  const start = Date.now()
  let state = await openRequests()

  while (state.active > 0) {
    if (Date.now() - start > ms) {
      throw new Error(`[upload tests] ${state.active} request(s) still open on the test server ${ms} ms after the test ended: ${state.open.join(', ')}. A test must cancel, release or await every upload it starts.`)
    }
    await new Promise((r) => setTimeout(r, 20))
    state = await openRequests()
  }
}

beforeAll(async () => {
  const file = expect.getState().testPath ?? 'unknown file'
  const res = await fetch(`/__u/claim?token=${token}&file=${encodeURIComponent(file)}`, { signal: AbortSignal.timeout(30_000) })

  if (res.status === 409) {
    const { holder } = (await res.json()) as { holder: string }

    throw new Error(`[upload tests] ${file} started while ${holder} holds the shared test server. The files share its state, so they must run one at a time: keep fileParallelism: false in vitest.browser.config.ts.`)
  }
})

afterEach(async () => {
  await drain()
})

afterAll(async () => {
  await fetch(`/__u/unclaim?token=${token}`, { signal: AbortSignal.timeout(30_000) })
})
