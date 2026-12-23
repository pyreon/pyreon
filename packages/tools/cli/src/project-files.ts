import { execFileSync } from 'node:child_process'
import { type Dirent, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { isBuildOutput } from '@pyreon/compiler/fs-route-convention'

interface ProjectListing {
  /** The project's own files, relative to the folder, sorted. */
  files: string[]
  /** What `files` leaves out and could still be your own: a folder (`lib/`) or a single file. */
  skipped: string[]
}

interface ListOptions {
  /** Leave out every other file, also from `skipped`. */
  only?: (path: string) => boolean
}

/** A file that is left out, and what to call it: its folder (`lib/`) or the file itself. */
export interface SkippedFile {
  path: string
  name: string
}

/**
 * The files under `dir` that belong to the project, relative to `dir`, sorted.
 * See {@link listProject}.
 */
export function projectFiles(dir: string, options: ListOptions = {}): string[] {
  return listProject(dir, options).files
}

/**
 * List the project in `dir`: every file except build output, by folder name.
 *
 * In a git repository only the files count that git tracks or would add, and of
 * those not the ones git ignores. In a folder that git ignores, names alone
 * decide, as outside a repository. Symbolic links are never followed, neither
 * to a file nor to a folder: they can lead out of the project or in a circle.
 *
 * A folder name can be wrong about your own code, so a command that uses this
 * list says what is in `skipped`. `node_modules` and `.git` are never there.
 */
export function listProject(dir: string, { only = () => true }: ListOptions = {}): ProjectListing {
  const { files, skipped } = scan(dir, only)

  return { files, skipped: namesOf(skipped) }
}

/**
 * The files that paths from a command line stand for, absolute: a file is itself,
 * a folder is its {@link listProject}. `skipped` is from `cwd`, without what
 * another of the paths brings in, as in `pyreon check . lib/`.
 */
export function listPaths(
  cwd: string,
  paths: readonly string[],
  only: (path: string) => boolean,
): ProjectListing & { missing: string[] } {
  const files = new Set<string>()
  const skipped: SkippedFile[] = []
  const missing: string[] = []
  for (const given of paths) {
    const abs = resolve(cwd, given)
    const kind = kindOf(abs)
    if (kind === 'missing') missing.push(given)
    else if (kind === 'file') {
      if (only(abs)) files.add(abs)
    } else {
      const folder = relative(cwd, abs)
      const listing = scan(abs, only)
      for (const path of listing.files) files.add(join(abs, path))
      for (const { path, name } of listing.skipped) {
        skipped.push({ path: join(abs, path), name: folder === '' ? name : `${folder}/${name}` })
      }
    }
  }

  return { files: [...files], skipped: namesOf(skipped.filter(({ path }) => !files.has(path))), missing }
}

/** The names of skipped files, each once: many of them are in one folder. */
export const namesOf = (skipped: SkippedFile[]): string[] => [...new Set(skipped.map(({ name }) => name))].sort()

function kindOf(path: string): 'file' | 'folder' | 'missing' {
  try {
    return statSync(path).isFile() ? 'file' : 'folder'
  } catch {
    return 'missing'
  }
}

/** {@link listProject} with every skipped file, for a command that asks for more than one kind of file. */
export const scanProject = (dir: string): { files: string[]; skipped: SkippedFile[] } => scan(dir, () => true)

function scan(dir: string, only: (path: string) => boolean): { files: string[]; skipped: SkippedFile[] } {
  const inGit = split(dir, [...gitFiles(dir, '--cached'), ...gitFiles(dir, '--others')], ignoredFiles(dir))
  const { files, skipped } = inGit.files.length > 0 ? inGit : split(dir, walk(dir, ''), new Set())

  return { files: files.filter(only).sort(), skipped: skipped.filter(({ path }) => only(path)) }
}

/**
 * The files under `dir` that differ from the last commit or are new, relative
 * to `dir`, sorted. Without what git ignores and without links. A folder name
 * does not matter here: a changed file in `lib/` is one you changed.
 */
export function changedFiles(dir: string): string[] {
  const hasCommit = gitPaths(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']).length > 0
  // `--relative`: from `dir` like the second list, not from the repository root.
  const changed = hasCommit ? gitPaths(dir, ['diff', '-z', '--relative', '--name-only', 'HEAD']) : gitFiles(dir, '--cached')
  const ignored = ignoredFiles(dir)
  const paths = [...new Set([...changed, ...gitFiles(dir, '--others')])].filter((path) => !ignored.has(path))

  return withoutLinks(dir, paths).sort()
}

/** What a command says about the code it left out: a folder name can be wrong about your own code. */
export const skippedNote = (command: string, skipped: readonly string[]): string =>
  `Skipped ${nameSkipped(skipped)}. The folder name says build output, or git ignores it. If it is your own code, pass the path: ${command} ${skipped[0]}`

/** `lib/, out/ and 3 more`. */
export function nameSkipped(skipped: readonly string[]): string {
  const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''

  return `${skipped.slice(0, 5).join(', ')}${more}`
}

const gitFiles = (dir: string, ...kind: string[]): string[] =>
  gitPaths(dir, ['ls-files', '-z', ...kind, '--exclude-standard'])

/** Files that git tracks although a pattern ignores them. */
const ignoredFiles = (dir: string): Set<string> => new Set(gitFiles(dir, '--cached', '--ignored'))

/** Tell the project's own files from those a folder name or git's ignore patterns leave out. */
function split(
  dir: string,
  listed: string[],
  ignored: Set<string>,
): { files: string[]; skipped: SkippedFile[] } {
  const paths = [...new Set(listed)].filter((path) => !path.split('/').some(isNeverOwn))
  const generatedFolder = generatedFolders(paths)
  const files: string[] = []
  const skipped: SkippedFile[] = []
  for (const path of withoutLinks(dir, paths)) {
    const folder = generatedFolder(path)
    if (folder !== null || ignored.has(path)) skipped.push({ path, name: folder ?? path })
    else files.push(path)
  }

  return { files, skipped }
}

/** Run git in `cwd` with NUL-separated output. Empty when it fails, e.g. outside a repository. */
function gitPaths(cwd: string, args: string[]): string[] {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1 << 30,
    })

    return out.split('\0').filter((path) => path !== '')
  } catch {
    return []
  }
}

/** A file itself, not a link to one. */
function isRegularFile(path: string): boolean {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/** The files that are really where their path says, with no link on the way. */
function withoutLinks(dir: string, paths: string[]): string[] {
  const root = realpathSync(dir)
  const folders = new Map<string, boolean>()
  const isInPlace = (folder: string): boolean => {
    try {
      return realpathSync(join(root, folder)) === join(root, folder)
    } catch {
      return false
    }
  }

  return paths.filter((path) => {
    const folder = dirname(path)
    if (!folders.has(folder)) folders.set(folder, isInPlace(folder))

    return folders.get(folder) === true && isRegularFile(join(root, path))
  })
}

/** For a path, the outermost folder on it that is generated by its name (`lib/`), or `null`. */
function generatedFolders(paths: string[]): (path: string) => string | null {
  const names = new Map<string, Set<string>>()
  for (const path of paths) {
    const parts = path.split('/')
    for (const [i, name] of parts.entries()) {
      const parent = parts.slice(0, i).join('/')
      names.set(parent, (names.get(parent) ?? new Set()).add(name))
    }
  }

  return (path) => {
    const parts = path.split('/').slice(0, -1)
    const at = parts.findIndex((name, i) => isGenerated(name, [...(names.get(parts.slice(0, i).join('/')) ?? [])]))

    return at === -1 ? null : `${parts.slice(0, at + 1).join('/')}/`
  }
}

/** Every path under `folder` that is not a folder, links too. */
function walk(root: string, folder: string): string[] {
  let entries: Dirent[]
  try {
    entries = readdirSync(join(root, folder), { withFileTypes: true })
  } catch {
    return []
  }

  return entries.flatMap((entry) => {
    if (isNeverOwn(entry.name)) return []
    const path = folder === '' ? entry.name : `${folder}/${entry.name}`

    return entry.isDirectory() ? walk(root, path) : [path]
  })
}

const isNeverOwn = (name: string): boolean => name === 'node_modules' || name === '.git'

function isGenerated(name: string, siblings: string[]): boolean {
  if (name.startsWith('.')) return name !== '.storybook'
  if (name === 'dist-ssr' || isBuildOutput(name, siblings)) return true

  return (name === 'out' || name === 'coverage') && siblings.includes('package.json')
}
