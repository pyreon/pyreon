import type { Plugin } from 'vite'
import type { ZeroConfig } from './types'

/**
 * What each main zero plugin was created with, for code that has only the
 * plugin list: `@pyreon/zero-cli`'s `build` command, and a zero plugin the user
 * adds by hand (`aiPlugin()`). A WeakMap, so the public Plugin object carries
 * no internal field, and callers can only read by plugin identity.
 */
const created = new WeakMap<Plugin, { config: ZeroConfig; served: boolean }>()

/** @internal Called by `zeroPlugin` for its main plugin. `served`: see `hasServer`. */
export function setZeroPluginConfig(plugin: Plugin, config: ZeroConfig, served: boolean): void {
  created.set(plugin, { config, served })
}

/**
 * Retrieve the `ZeroConfig` that was passed to `zeroPlugin(userConfig)`
 * when the plugin was created. Returns `undefined` if the argument
 * isn't a recognized pyreon-zero main plugin instance.
 */
export function getZeroPluginConfig(plugin: Plugin): ZeroConfig | undefined {
  return created.get(plugin)?.config
}

/**
 * Does the app that `plugins` builds have a server once it is deployed (see
 * `hasServer`)? `true` when no zero plugin says otherwise.
 */
export function pluginsHaveServer(plugins: readonly Plugin[]): boolean {
  return plugins.every((plugin) => created.get(plugin)?.served !== false)
}
