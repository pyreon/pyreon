/**
 * What a zero Vite plugin's dev-server hook (`configureServer`) has in
 * production (#5086).
 *
 * A `configureServer` middleware runs only under `vite dev`. When it serves or
 * decides something a deployed app also needs, production must do the same
 * through another path, or the app behaves differently once deployed: the
 * locale redirect of `i18nRouting()` existed only in dev, and `aiPlugin()`
 * served `/.well-known/openapi.yaml` in dev but never emitted it.
 *
 * So every zero plugin with a `configureServer` hook declares its production
 * counterpart, and `tests/dev-parity.test.ts` fails a plugin that declares
 * nothing (found by scanning the sources for the hook as a method, a
 * property, a shorthand or a quoted key, so a new plugin cannot be missed),
 * names a build hook it does not have, or names a runtime path production
 * does not share. A `configurePreviewServer` hook (`vite preview`) counts
 * too and is covered by the same declaration. Other hooks of an
 * `apply: 'serve'` plugin are dev-only by construction and need none. What it
 * cannot see: a hook assembled from a computed non-literal key, and whether
 * the counterpart produces the same result.
 */
import type { Plugin } from 'vite'

/** Where a plugin's declaration lives on the plugin object. Registry-keyed: also read across bundled copies. */
export const DEV_PARITY: unique symbol = Symbol.for('pyreon.zero.devParity') as never

export type DevParity =
  /** Production gets the same result from this build hook of the same plugin (files emitted, sources generated). */
  | { readonly build: 'buildStart' | 'generateBundle' | 'writeBundle' | 'closeBundle' }
  /**
   * Production runs the same code at request time: the name of a function
   * exported by `pipeline.ts` that both this plugin's module and
   * `entry-server.ts` call (the test checks the export and both references;
   * it cannot see that every dev request reaches the call).
   */
  | { readonly runtime: string }
  /** The hook only serves development (HMR, dev TLS, watching): say why nothing in production needs it. */
  | { readonly devOnly: string }

/** `plugin`, declaring `parity`. */
export function declareDevParity<P extends Plugin>(plugin: P, parity: DevParity): P {
  ;(plugin as P & { [DEV_PARITY]?: DevParity })[DEV_PARITY] = parity

  return plugin
}

/** The declaration of `plugin`, if any. */
export function devParityOf(plugin: Plugin): DevParity | undefined {
  return (plugin as Plugin & { [DEV_PARITY]?: DevParity })[DEV_PARITY]
}
