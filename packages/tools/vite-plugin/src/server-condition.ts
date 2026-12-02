import { defaultClientConditions, defaultServerConditions } from 'vite'
import type { ConfigEnv, EnvironmentOptions } from 'vite'

/**
 * The export condition Pyreon's own tooling sets for code that renders on a
 * server. A package whose default entry carries server-only code that its
 * `browser` build leaves out (`@pyreon/query`'s request scoping) lists it
 * FIRST among its server keys, so Pyreon never depends on a runtime's own
 * condition names (`workerd`, `worker`, `edge-light`) to pick the server
 * build. See `.agents/rules/architecture.md`.
 */
export const PYREON_SERVER_CONDITION = 'pyreon-server'

/**
 * `configEnvironment`: add {@link PYREON_SERVER_CONDITION} to every
 * environment that is not a browser client — Vite SSR on a node target AND on
 * `ssr.target: 'webworker'` (whose defaults are browser conditions), and any
 * custom server environment — and, under a test runner ({@link isTestRunner}),
 * to the client environment too: a DOM test suite (happy-dom, jsdom) may render
 * on the server in the same process, so it must get the server build (which
 * runs the same in a DOM). Vite REPLACES its defaults when conditions are set,
 * so when none are set yet the defaults for that environment are spelled out.
 */

/**
 * A test runner, keyed on the RUNNER, never on `--mode` alone: Vitest sets
 * `process.env.VITEST` before it loads the config and always runs Vite as a
 * dev server (`command: 'serve'`), whatever `--mode` it is given; a `mode:
 * 'test'` dev server counts too. A build (`command: 'build'`) is never one, so
 * a production client bundle never gets the server build, whatever its
 * `--mode` or `NODE_ENV`.
 */
export function isTestRunner(env: Pick<ConfigEnv, 'command' | 'mode'>): boolean {
  // pyreon-lint-disable-next-line pyreon/no-secret-in-shared-module -- a Vite plugin runs only in Node; this file is never bundled for a client
  return env.command === 'serve' && (process.env.VITEST !== undefined || env.mode === 'test')
}

export function serverConditionFor(
  name: string,
  config: EnvironmentOptions,
  env: Pick<ConfigEnv, 'command' | 'mode'> & { isSsrTargetWebworker?: boolean | undefined },
): EnvironmentOptions | undefined {
  const client = (config.consumer ?? (name === 'client' ? 'client' : 'server')) === 'client'
  if (client && !isTestRunner(env)) return undefined
  const existing = config.resolve?.conditions
  if (existing?.includes(PYREON_SERVER_CONDITION)) return undefined
  // An array returned from `configEnvironment` is APPENDED to the existing one.
  if (existing !== undefined) return { resolve: { conditions: [PYREON_SERVER_CONDITION] } }
  const defaults = client || env.isSsrTargetWebworker === true ? defaultClientConditions : defaultServerConditions

  return { resolve: { conditions: [PYREON_SERVER_CONDITION, ...defaults] } }
}
