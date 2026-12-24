import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { normalizePath } from 'vite'
import { readPackageJson } from './optional-peers'

/** The package that a file belongs to. */
export interface PackageOwner {
  /** Its real folder. */
  root: string
  /**
   * Whether the file is a build for the Bun runtime, and not the source of the package:
   *
   *     "exports": { "bun": "./src/bun.js", "node": "./src/node.js" }
   *
   * The `bun` that names it has a `node` beside it, so the author chooses by runtime.
   */
  isForBun(file: string): boolean
  /** The source files that it names and does not have. */
  missingSources(): string[]
}

/** By the closest `package.json` that has `exports` or `imports`. One that is only there for its `type` is passed by. */
export function packageOwner(folder: string): PackageOwner | undefined {
  for (let dir = folder; ; dir = dirname(dir)) {
    const { exports, imports } = readPackageJson(join(dir, 'package.json')) ?? {}
    if (exports || imports) {
      const names = bunNames([exports, imports])
        .map(({ path, besideNode }) => ({ parts: normalizePath(join(dir, path)).split('*'), besideNode }))
        // The longest name is the closest one: `./src/work.ts` before `./src/*.ts`.
        .sort((a, b) => b.parts.join('').length - a.parts.join('').length)

      return {
        root: realpathSync(dir),
        isForBun: (file) => names.find(({ parts }) => fits(parts, file))?.besideNode ?? false,
        missingSources: () => names.flatMap(({ parts, besideNode }) => (besideNode || parts.length > 1 || existsSync(parts[0]!) ? [] : parts)),
      }
    }
    if (dirname(dir) === dir) return undefined
  }
}

/** Each file under a `bun`, at any depth. `besideNode` belongs to that `bun`, and is not set outside of one. */
function bunNames(entry: unknown, besideNode?: boolean): { path: string; besideNode: boolean }[] {
  // In `imports`, a name can lead to another package: that is no path.
  if (typeof entry === 'string') return besideNode !== undefined && entry.startsWith('.') ? [{ path: entry, besideNode }] : []
  if (typeof entry !== 'object' || entry === null) return []

  return Object.entries(entry).flatMap(([key, value]) => bunNames(value, key === 'bun' ? 'node' in entry : besideNode))
}

/** `parts` are what stands around each `*` of a name. */
const fits = (parts: string[], file: string): boolean =>
  parts.length === 1 ? file === parts[0] : file.startsWith(parts[0]!) && file.endsWith(parts.at(-1)!)
