/**
 * WebKit allows 100 `pushState` / `replaceState` calls in 10 seconds and
 * throws a SecurityError after that. It counts for the top page, and all test
 * files run in frames of that one page, so the files share the limit: which
 * test fails depends on the order and on how fast the machine is.
 *
 * A test therefore starts only when the last 10 seconds left it room for
 * {@link PER_TEST} calls. The calls are logged on the top window, where every
 * file finds them. Setup file of the engines run, a no-op outside WebKit.
 */
import { afterEach, beforeEach } from 'vitest'
import { server } from 'vitest/browser'

const LIMIT = 100
/** A little more than WebKit's 10 seconds: its clock and this one are read at different moments. */
const WINDOW_MS = 10_500
/** The most calls one test may make, its hooks included. */
const PER_TEST = 40

if (server.browser === 'webkit') {
  const top = window.top as Window & { __historyCalls?: number[] }
  const calls = (top.__historyCalls ??= [])

  for (const method of ['pushState', 'replaceState'] as const) {
    const original = History.prototype[method]
    History.prototype[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      calls.push(Date.now())
      original.apply(this, args)
    }
  }

  const recent = (): number => {
    const since = Date.now() - WINDOW_MS
    while (calls.length > 0 && calls[0]! < since) calls.shift()

    return calls.length
  }

  let before = 0
  beforeEach(async () => {
    while (recent() > LIMIT - PER_TEST) await new Promise((resolve) => setTimeout(resolve, 50))
    before = Date.now()
  }, WINDOW_MS + 10_000)

  // Runs after the file's own hooks, so their calls count too.
  afterEach(() => {
    const made = calls.filter((at) => at >= before).length
    if (made > PER_TEST) throw new Error(`This test made ${made} history calls; the limit in webkit-history-limit.setup.ts is ${PER_TEST} per test.`)
  })
}
