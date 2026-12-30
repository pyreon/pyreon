/**
 * Build-time loader for public (`ZERO_PUBLIC_*`) environment variables.
 *
 * Server-only (uses Vite's `loadEnv`). Kept in its own tiny module — NOT in
 * `vite-plugin.ts` — so it can be unit-tested without dragging the whole plugin
 * graph (router / sized-map / sub-plugins) into the test.
 *
 * Vite is imported LAZILY, inside the function. `vite` is a peer that apps
 * keep in devDependencies, and this module is reachable from
 * `@pyreon/zero/server`, which a deployed SSR server loads after a
 * `--production` install: a static import made the server fail at boot with
 * `Cannot find package 'vite'` (#4926, locked by `no-static-vite-import.test.ts`).
 */
import { PUBLIC_ENV_PREFIX, type SchemaEntry, validateEnv } from './env'

/**
 * Load `ZERO_PUBLIC_*` vars (from `.env*` files + shell env, via Vite's
 * `loadEnv`) and strip the prefix. This snapshot is inlined into BOTH the client
 * and SSR bundles as the `__ZERO_PUBLIC_ENV__` define, so `publicEnv()` reads it
 * isomorphically. ONLY prefixed vars are included — a secret (no prefix) can
 * never reach the client bundle.
 */
export async function loadPublicEnvVars(
  mode: string,
  /** The folder with the files (`envFolder`). */
  folder: string | false,
): Promise<Record<string, string>> {
  const { loadEnv } = await import('vite')
  const raw = loadEnv(mode, folder, PUBLIC_ENV_PREFIX)
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith(PUBLIC_ENV_PREFIX)) out[key.slice(PUBLIC_ENV_PREFIX.length)] = value
  }
  return out
}

/**
 * Build-time gate for a declared `zero({ env })` public-env schema. Validates
 * the loaded public snapshot against the schema: on a `build` command a
 * missing/invalid var THROWS (fails the build); in dev (`serve`) it warns
 * instead so an incomplete local `.env` doesn't block iteration. No-op when no
 * schema is declared.
 */
export function assertPublicEnv(
  envSchema: Record<string, SchemaEntry> | undefined,
  publicEnvVars: Record<string, string>,
  command: 'build' | 'serve' | undefined,
): void {
  if (!envSchema || Object.keys(envSchema).length === 0) return
  try {
    validateEnv(envSchema, publicEnvVars)
  } catch (err) {
    // `zero({ env })` validates PUBLIC vars, and the schema keys omit the
    // `ZERO_PUBLIC_` prefix (they're matched against the prefix-STRIPPED
    // snapshot). A common failure is setting the var WITHOUT the prefix (so it
    // stays private and never reaches this gate), or putting a genuinely-secret
    // var here at all — the bare "required but not set" doesn't say either.
    // Append the prefix hint so the fix is unambiguous.
    const hint =
      '\n[Pyreon] zero({ env }) validates PUBLIC env vars. In your .env set each with the ' +
      "`ZERO_PUBLIC_` prefix (e.g. `ZERO_PUBLIC_API_URL=…`) — the schema key omits it. Secrets don't " +
      'belong here: keep them server-side and validate at runtime with `validateEnv()`.\n'
    const augmented = new Error((err as Error).message + hint)
    if (command === 'build') throw augmented
    console.warn(augmented.message)
  }
}
