/**
 * The folder of the app: Vite's `root`. What belongs to the app is below it
 * (`src/routes`, `src/favicon.svg`), wherever the command was started.
 */
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/**
 * The folder, before Vite has resolved it: for a plugin's `apply` function and
 * its `config` hook. From `configResolved` on it is `resolved.root`.
 */
export function projectFolder(config: { root?: string | undefined }): string {
  return resolve(config.root || '.')
}

/**
 * `plugin`, for the apps whose folder `isFor` accepts. A plugin factory runs
 * before Vite knows its `root`, and a `config` hook cannot change the list of
 * plugins any more. Vite asks `apply` in between: with the config, `root`
 * included, and before any hook.
 */
export function onlyInFolder(plugin: Plugin, isFor: (root: string) => boolean): Plugin {
  const own = plugin.apply
  plugin.apply = function (config, env) {
    const applies = typeof own === 'function' ? own.call(this, config, env) : own === undefined || own === env.command

    return applies && isFor(projectFolder(config))
  }

  return plugin
}
