/**
 * The packages of a workspace that a scan runs in another way than their app.
 *
 * One run has one compat layer: the one in the Vite config of the folder that it
 * starts in. A mounted component goes through one wrapper per process
 * (`_setAppComponent`), so the app in `apps/shop` with `compat: 'react'` and the
 * Pyreon package beside it cannot both be right in a scan of the whole
 * workspace. What the scan says about the other one is not about its code, so it
 * names it.
 */
import { existsSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { CONFIG_ENV, compatOf, type ConfigLoader, flattenPlugins, pyreonPlugin, viteConfigLoader } from './project-alias'

const VITE_CONFIGS = ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'].map((extension) => `vite.config.${extension}`)

/** The folder with the Vite config that builds `file`, `undefined` when its package has none or it is `root`. */
function appFolder(file: string, root: string): string | undefined {
  for (let folder = dirname(file); folder !== root; folder = dirname(folder)) {
    if (VITE_CONFIGS.some((name) => existsSync(join(folder, name)))) return folder
    if (folder === dirname(folder) || existsSync(join(folder, 'package.json'))) return undefined
  }

  return undefined
}

const nameOf = (compat: string | undefined): string => compat ?? 'none'

/**
 * A warning about the packages whose own `pyreon()` names another layer than
 * `compat`, which this run has. `files` are those of the components that ran. A
 * package whose config does not load, or that does not use `pyreon()`, is not
 * compared.
 */
export async function otherLayersWarning(
  root: string,
  files: Iterable<string>,
  compat: string | undefined,
  loader?: ConfigLoader,
): Promise<string | undefined> {
  const folders = new Set<string>()
  for (const file of files) {
    const folder = appFolder(file, root)
    if (folder) folders.add(folder)
  }
  const load = folders.size > 0 ? (loader ?? (await viteConfigLoader())) : undefined
  if (!load) return undefined

  const others: { folder: string; compat: string | undefined }[] = []
  for (const folder of [...folders].sort()) {
    const plugins = await load(CONFIG_ENV, undefined, folder)
      .then((loaded) => flattenPlugins(loaded?.config?.plugins))
      .catch(() => [])
    if (pyreonPlugin(plugins) && compatOf(plugins) !== compat) {
      others.push({ folder: relative(root, folder).split(sep).join('/'), compat: compatOf(plugins) })
    }
  }
  if (others.length === 0) return undefined

  const named = others.map((other) => `${other.folder} (${nameOf(other.compat)})`).join(', ')

  return (
    `by their own vite config, these packages have another compat layer than this run (${nameOf(compat)}): ${named}. ` +
    `What it says about their components is not what they do in their app. ` +
    `One run has one layer, so run \`atlas verify\` in ${others.map((other) => other.folder).join(' and in ')}.`
  )
}
