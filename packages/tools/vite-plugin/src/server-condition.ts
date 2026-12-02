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
 * custom server environment — and, under a test runner (`mode: 'test'`), to
 * the client environment too: a DOM test suite (happy-dom, jsdom) may render
 * on the server in the same process, so it must get the server build (which
 * runs the same in a DOM). Vite REPLACES its defaults when conditions are set,
 * so when none are set yet the defaults for that environment are spelled out.
 */
export function serverConditionFor(
  name: string,
  config: EnvironmentOptions,
  env: Pick<ConfigEnv, 'mode'> & { isSsrTargetWebworker?: boolean | undefined },
): EnvironmentOptions | undefined {
  const client = (config.consumer ?? (name === 'client' ? 'client' : 'server')) === 'client'
  if (client && env.mode !== 'test') return undefined
  const existing = config.resolve?.conditions
  if (existing?.includes(PYREON_SERVER_CONDITION)) return undefined
  // An array returned from `configEnvironment` is APPENDED to the existing one.
  if (existing !== undefined) return { resolve: { conditions: [PYREON_SERVER_CONDITION] } }
  const defaults = client || env.isSsrTargetWebworker === true ? defaultClientConditions : defaultServerConditions

  return { resolve: { conditions: [PYREON_SERVER_CONDITION, ...defaults] } }
}
