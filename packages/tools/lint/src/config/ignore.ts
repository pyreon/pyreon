import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/** Is this path ignored? Pass `true` for a folder: a pattern like `out/` matches folders only. */
export type IgnoreFilter = (path: string, isFolder?: boolean) => boolean

/**
 * Create a filter function that returns true if a file path should be ignored.
 *
 * Reads `.pyreonlintignore` and `.gitignore` in the given directory, and no
 * ignore file above or below it. The patterns work as in git: the last one that
 * matches decides, `!pattern` brings a path back, and nothing inside an ignored
 * folder can be brought back.
 *
 * @example
 * ```ts
 * import { createIgnoreFilter } from "@pyreon/lint"
 *
 * const isIgnored = createIgnoreFilter(process.cwd())
 * if (!isIgnored("src/app.tsx")) lintFile(...)
 * ```
 */
export function createIgnoreFilter(
  cwd: string,
  extraIgnore?: string | undefined,
): IgnoreFilter {
  const resolvedCwd = resolve(cwd)
  const files = [join(resolvedCwd, '.pyreonlintignore'), join(resolvedCwd, '.gitignore')]
  if (extraIgnore) files.push(resolve(extraIgnore))
  // Each file decides on its own, so a `!pattern` in `.gitignore` cannot bring
  // back what `.pyreonlintignore` excludes.
  const ignoreFiles = files.map(readRules).filter((rules) => rules.length > 0)
  const folders = new Map<string, boolean>()

  const ignores = (path: string, isFolder: boolean): boolean =>
    ignoreFiles.some((rules) => {
      const last = rules.findLast((rule) => (isFolder || !rule.folderOnly) && rule.matches(path))

      return last !== undefined && !last.negated
    })

  const isFolderIgnored = (folder: string): boolean => {
    if (folder === '') return false
    let ignored = folders.get(folder)
    if (ignored === undefined) {
      ignored = isFolderIgnored(parentOf(folder)) || ignores(folder, true)
      folders.set(folder, ignored)
    }

    return ignored
  }

  return (filePath, isFolder = false) => {
    const path = relative(resolvedCwd, resolve(filePath)).replace(/\\/g, '/')
    // The patterns say nothing about the folders outside of `cwd`.
    if (path.startsWith('../')) return ignores(path, isFolder)

    return isFolder ? isFolderIgnored(path) : isFolderIgnored(parentOf(path)) || ignores(path, false)
  }
}

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

interface IgnoreRule {
  negated: boolean
  folderOnly: boolean
  matches: (path: string) => boolean
}

function readRules(file: string): IgnoreRule[] {
  if (!existsSync(file)) return []
  try {
    return readFileSync(file, 'utf-8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map(compileRule)
  } catch {
    return []
  }
}

/**
 * Compile one line of an ignore file. Supports `*` (any characters but a
 * slash), `**` (any folders), `?` (one character), a leading `!` (bring back)
 * and a trailing `/` (folders only). A slash anywhere else ties the pattern to
 * the folder of the ignore file; without one it matches a name at any depth.
 */
function compileRule(line: string): IgnoreRule {
  const negated = line.startsWith('!')
  const folderOnly = line.endsWith('/')
  const pattern = line.slice(negated ? 1 : 0, folderOnly ? -1 : undefined)
  const regex = globToRegex(pattern.startsWith('/') ? pattern.slice(1) : pattern)

  return {
    negated,
    folderOnly,
    matches: (path) => regex.test(pattern.includes('/') ? path : path.slice(path.lastIndexOf('/') + 1)),
  }
}

const GLOB_CHAR_MAP: Record<string, string> = {
  '?': '[^/]',
  '.': '\\.',
  '/': '/',
}

function handleStar(glob: string, pos: number): { pattern: string; advance: number } {
  if (glob[pos + 1] === '*') {
    if (glob[pos + 2] === '/') return { pattern: '(?:.*/)?', advance: 3 }
    return { pattern: '.*', advance: 2 }
  }
  return { pattern: '[^/]*', advance: 1 }
}

function globToRegex(glob: string): RegExp {
  let result = '^'
  let i = 0

  while (i < glob.length) {
    const ch = glob[i] as string
    if (ch === '*') {
      const star = handleStar(glob, i)
      result += star.pattern
      i += star.advance
    } else {
      result += GLOB_CHAR_MAP[ch] ?? escapeRegex(ch)
      i++
    }
  }

  result += '$'
  return new RegExp(result)
}

function escapeRegex(str: string): string {
  return str.replace(/[\\^$+{}[\]|()]/g, '\\$&')
}
