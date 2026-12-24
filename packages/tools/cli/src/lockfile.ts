/** The versions a lockfile has for a package. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isVersion } from '@pyreon/version-order'
import { detectPackageManager, type PackageManager } from './package-manager'
import { upwards } from './upwards'

interface Lockfile {
  file: string
  versionsIn: (text: string, name: string) => string[]
}

/** The text ones. `bun.lockb` is binary: it says nothing here. */
const LOCKFILE: Record<PackageManager['name'], Lockfile> = {
  bun: { file: 'bun.lock', versionsIn: behindTheName },
  pnpm: { file: 'pnpm-lock.yaml', versionsIn: behindTheName },
  yarn: { file: 'yarn.lock', versionsIn: belowTheName },
  npm: { file: 'package-lock.json', versionsIn: inPackages },
}

/** `["@pyreon/core@0.60.0", …]` in bun.lock, `'@pyreon/core@0.60.0(typescript@6.0.3)':` in pnpm-lock.yaml. */
function behindTheName(text: string, name: string): string[] {
  const [, ...rest] = text.split(`${name}@`)

  return rest.map((behind) => /^[\w.+-]*/.exec(behind)![0])
}

/** What Yarn writes for a folder (`link:`, `portal:`, `workspace:`), which it gives no version: the first is of Yarn 1. */
const NO_VERSION = ['0.0.0', '0.0.0-use.local']

/** `"@pyreon/core@^0.59.0", "@pyreon/core@^0.60.0":` and on the next line `version "0.60.0"`, or `version: 0.60.0` since Yarn 2. */
function belowTheName(text: string, name: string): string[] {
  const lines = text.split(/\r?\n/)
  const versions = lines.flatMap((line, i) => (/^\s/.test(line) || !line.includes(`${name}@`) ? [] : (/^\s+version:? "?([^"\s]+)/.exec(lines[i + 1] ?? '')?.[1] ?? [])))

  return versions.filter((version) => !NO_VERSION.includes(version))
}

/** `"node_modules/@pyreon/core": { "version": "0.60.0" }`. */
function inPackages(text: string, name: string): string[] {
  const { packages = {} } = JSON.parse(text) as { packages?: Record<string, { version?: string }> }

  return Object.entries(packages).flatMap(([path, { version }]) => (path.endsWith(`node_modules/${name}`) ? (version ?? []) : []))
}

/**
 * The versions the project's lockfile has for `name`, none when it says nothing about it: there is no lockfile, it is one that is
 * not read here, or the package is a part of the workspace.
 */
export function lockedVersions(cwd: string): (name: string) => string[] {
  const { file, versionsIn } = LOCKFILE[detectPackageManager(cwd).name]
  const path = upwards(cwd)
    .map((folder) => join(folder, file))
    .find((candidate) => existsSync(candidate))
  if (path === undefined) return () => []
  const text = readFileSync(path, 'utf8')

  return (name) => {
    try {
      return [...new Set(versionsIn(text, name).filter(isVersion))]
    } catch {
      // Conflict marks of a merge, or an empty file: the install says so.
      return []
    }
  }
}
