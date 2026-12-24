import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { namesOf, type SkippedFile, scanProject } from './project-files'

const DEPENDENCIES = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const

/** A package below the folder a command runs in. It has versions of its own, so its code is not the code of that folder. */
export interface NestedPackage {
  /** `apps/web` */
  folder: string
  /** Its `package.json`; `null` when that is not JSON (a template, or a merge conflict). */
  manifest: Record<string, unknown> | null
  /** Its files, without those of a package below it. */
  files: string[]
}

/** The files below a folder, by the package they belong to. */
export interface Workspace {
  nested: NestedPackage[]
  /** Those of the folder itself. */
  own: string[]
  /** What of the folder itself is left out of `own`, and could still be code of yours: a folder (`lib/`) or a file. */
  skipped: (only: (path: string) => boolean) => string[]
}

/**
 * Read the folder once: for a big repository that is most of the time a command takes.
 *
 * A `package.json` with neither a name nor dependencies makes no package: `{ "type": "module" }` only says how to read the
 * files beside it.
 */
export function readWorkspace(root: string): Workspace {
  const { files, skipped } = scanProject(root)
  const nested = new Map(files.flatMap((path) => packageAt(root, path) ?? []).map((p) => [p.folder, p]))
  const ownerOf = (path: string): NestedPackage | undefined => {
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) {
      const owner = nested.get(path.slice(0, at))
      if (owner) return owner
    }

    return undefined
  }
  const own: string[] = []
  for (const path of files) (ownerOf(path)?.files ?? own).push(path)
  const ownSkipped: SkippedFile[] = skipped.filter(({ path }) => ownerOf(path) === undefined)

  return { nested: [...nested.values()], own, skipped: (only) => namesOf(ownSkipped.filter(({ path }) => only(path))) }
}

function packageAt(root: string, path: string): NestedPackage | undefined {
  if (!path.endsWith('/package.json')) return undefined
  const text = readFileSync(join(root, path), 'utf8')
  const manifest = parsed(text)
  const isPackage = manifest === null ? new RegExp(`"(?:name|${DEPENDENCIES.join('|')})"\\s*:`).test(text) : ['name', ...DEPENDENCIES].some((key) => key in manifest)

  return isPackage ? { folder: path.slice(0, -'/package.json'.length), manifest, files: [] } : undefined
}

/** Whether a source file of the package names a `@pyreon/*` package. */
export function usesPyreon(root: string, { files }: NestedPackage): boolean {
  return files.some((path) => /\.[mc]?[jt]sx?$/.test(path) && readFileSync(join(root, path), 'utf8').includes('@pyreon/'))
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown

    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}
