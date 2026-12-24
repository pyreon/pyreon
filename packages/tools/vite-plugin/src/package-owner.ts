import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { normalizePath } from 'vite'
import { readPackageJson } from './optional-peers'

/**
 * The package that a file belongs to. `bun` in its `package.json` has two meanings: the source of the package, or a choice of
 * the runtime. It is a choice where the author names a file for Node too:
 *
 *     "exports": { "bun": "./src/bun.js", "node": "./src/node.js" }
 */
export interface PackageOwner {
  /** Its real folder. */
  root: string
  /** Whether the file, one that the package exports, is a build for the Bun runtime. */
  isForBun(file: string): boolean
  /**
   * What a name of its own (`#db`, in `imports`) leads to under these conditions, and whether that is a choice of the runtime.
   * It is one too where `bun` names another package or `bun:sqlite`: that is no source of this package.
   */
  ownName(name: string, conditions: string[]): { target: string | undefined; byRuntime: boolean } | undefined
  /** The source files that it names and does not have. */
  missingSources(): string[]
}

/** By the closest `package.json` that has `exports` or `imports`. One that is only there for its `type` is passed by. */
export function packageOwner(folder: string): PackageOwner | undefined {
  for (let dir = folder; ; dir = dirname(dir)) {
    const { exports, imports } = readPackageJson(join(dir, 'package.json')) ?? {}
    if (exports || imports) {
      const fileOf = (path: string) => normalizePath(join(dir, path))
      const forBun = bunTargets(exports).map(({ target, besideNode }) => ({ parts: fileOf(target).split('*'), besideNode }))
      const names = Object.entries(imports ?? {}).map(([name, entry]) => ({ parts: name.split('*'), entry: entry as unknown }))

      return {
        root: realpathSync(dir),
        isForBun: (file) => closest(forBun, file)?.besideNode ?? false,
        ownName(name, conditions) {
          const found = closest(names, name)
          if (!found) return undefined
          const [start, end = ''] = found.parts as [string, string?]

          return {
            target: targetOf(found.entry, conditions)?.replaceAll('*', () => name.slice(start.length, name.length - end.length)),
            byRuntime: bunTargets(found.entry).some(({ target, besideNode }) => besideNode || !target.startsWith('.')),
          }
        },
        missingSources: () =>
          bunTargets([exports, imports])
            .filter(({ target, besideNode }) => target.startsWith('.') && !target.includes('*') && !besideNode)
            .map(({ target }) => fileOf(target))
            .filter((file) => !existsSync(file)),
      }
    }
    if (dirname(dir) === dir) return undefined
  }
}

/** Each target under a `bun`, at any depth. `besideNode` belongs to that `bun`, and is not set outside of one. */
function bunTargets(entry: unknown, besideNode?: boolean): { target: string; besideNode: boolean }[] {
  if (typeof entry === 'string') return besideNode === undefined ? [] : [{ target: entry, besideNode }]
  if (typeof entry !== 'object' || entry === null) return []

  return Object.entries(entry).flatMap(([key, value]) => bunTargets(value, key === 'bun' ? 'node' in entry : besideNode))
}

/** The first target whose conditions all hold, as Node and Vite look it up. */
function targetOf(entry: unknown, conditions: string[]): string | undefined {
  if (typeof entry === 'string') return entry
  if (typeof entry !== 'object' || entry === null) return undefined
  for (const [key, value] of Object.entries(entry)) {
    const target = Array.isArray(entry) || key === 'default' || conditions.includes(key) ? targetOf(value, conditions) : undefined
    if (target) return target
  }

  return undefined
}

/** The longest one that fits: `./src/work.ts` before `./src/*.ts`. `parts` are what stands around each `*`. */
function closest<T extends { parts: string[] }>(all: T[], text: string): T | undefined {
  const fits = all.filter(({ parts }) => (parts.length === 1 ? text === parts[0] : text.startsWith(parts[0]!) && text.endsWith(parts.at(-1)!)))

  return fits.sort((a, b) => b.parts.join('').length - a.parts.join('').length)[0]
}
