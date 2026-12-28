/** Which package manager a project uses, and what each of them is asked to do. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { upwards } from './upwards'

export interface PackageManager {
  name: 'bun' | 'pnpm' | 'yarn' | 'npm'
  /** Args to install the given packages (prepended to the package list). */
  addArgs: string[]
  /** What installs the project as it is, from its lockfile. */
  install: string
  /** What installs the versions that `pyreon upgrade --write` wrote into `package.json`. */
  afterUpgrade: string
  /** What to know before running `afterUpgrade`. */
  note?: string
}

const BUN: PackageManager = { name: 'bun', addArgs: ['add'], install: 'bun install', afterUpgrade: 'bun install' }

const PNPM: PackageManager = { name: 'pnpm', addArgs: ['add'], install: 'pnpm install', afterUpgrade: 'pnpm install' }

const YARN: PackageManager = { name: 'yarn', addArgs: ['add'], install: 'yarn install', afterUpgrade: 'yarn install' }

/**
 * Not `npm install`: it starts from the versions in the lockfile, and those still ask for each other in the old version, so npm
 * stops with `ERESOLVE`.
 */
const NPM: PackageManager = {
  name: 'npm',
  addArgs: ['install'],
  install: 'npm install',
  afterUpgrade: 'npm update',
  note: '`npm update` also raises your other packages within their ranges. `npm install` can stop with ERESOLVE here.',
}

const LOCKFILES: [string, PackageManager][] = [
  ['bun.lock', BUN],
  ['bun.lockb', BUN],
  ['pnpm-lock.yaml', PNPM],
  ['yarn.lock', YARN],
  ['package-lock.json', NPM],
]

const lockfileIn = (folder: string): PackageManager | undefined => LOCKFILES.find(([file]) => existsSync(join(folder, file)))?.[1]

/** `"packageManager": "pnpm@10.4.1"` in a `package.json`: the project says it itself. */
function namedIn(folder: string): PackageManager | undefined {
  try {
    const { packageManager } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { packageManager?: unknown }
    const name = typeof packageManager === 'string' ? packageManager.split('@', 1)[0] : undefined

    return [BUN, PNPM, YARN, NPM].find((manager) => manager.name === name)
  } catch {
    return undefined
  }
}

const firstOf = (cwd: string, read: (folder: string) => PackageManager | undefined): PackageManager | undefined => {
  for (const folder of upwards(cwd)) {
    const found = read(folder)
    if (found) return found
  }

  return undefined
}

/** A lockfile here or above: the versions are decided, also when nothing is installed yet. */
export const isLocked = (cwd: string): boolean => firstOf(cwd, lockfileIn) !== undefined

/**
 * The package manager of the nearest folder that says one, from `cwd` upwards (so it works from a subdirectory, like the package
 * managers themselves): by `packageManager` in its `package.json`, or else by its lockfile. npm when none does.
 */
export const detectPackageManager = (cwd: string): PackageManager => firstOf(cwd, (folder) => namedIn(folder) ?? lockfileIn(folder)) ?? NPM
