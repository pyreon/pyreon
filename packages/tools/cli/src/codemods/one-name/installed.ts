import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type ts from 'typescript'
import type { ByHand } from '../types'
import { RAISED_ALREADY } from '../../upgrade-command'
import type { NameChange } from './names'

interface Package {
  name: string
  version?: string
}

/** A `package.json`. One that is not there says nothing, and neither does one that is no JSON: a template has `{{name}}` in it. */
export function manifestAt(path: string): Partial<Package> {
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Partial<Package>
  } catch {
    return {}
  }
}

/** What to do when the versions were raised before the codemod ran. */
export const PUT_BACK = `Put the old versions back (${RAISED_ALREADY}), install, then run`

/**
 * Which `@pyreon/*` packages of a project have the new names already. Their types say nothing about old names, and a word
 * that means the same in both (`auth.status`) would be taken for one that still has to change.
 */
export class Installed {
  private readonly byDirectory = new Map<string, Package | undefined>()

  constructor(private readonly since: string) {}

  /** Whether a file belongs to a package of the new version. */
  isNew = (fileName: string): boolean => {
    const version = this.near(dirname(fileName))?.version

    return version !== undefined && this.hasNewNames(version)
  }

  /** The changes that some package of the program still has in front of it. A package the program does not have counts. */
  toDo(changes: readonly NameChange[], program: ts.Program): NameChange[] {
    const seen = new Map<string, boolean>()
    for (const { fileName } of program.getSourceFiles()) {
      const { name } = this.near(dirname(fileName)) ?? {}
      if (name?.startsWith('@pyreon/')) seen.set(name, (seen.get(name) ?? true) && this.isNew(fileName))
    }

    return changes.filter((c) => seen.get(packageOfChange(c)) !== true)
  }

  /**
   * One line for each package that is new here while the project has its old names in it: they can be right (`status` of
   * 0.60, called) or left over from 0.59, and only the old types tell which.
   */
  unclear(files: readonly ts.SourceFile[], changes: readonly NameChange[], program: ts.Program, command: string): (ByHand & { fileName: string })[] {
    const packages = new Map<string, string>()
    for (const { fileName } of program.getSourceFiles()) {
      const { name, version } = this.near(dirname(fileName)) ?? {}
      if (name !== undefined && version !== undefined && this.isNew(fileName)) packages.set(name, version)
    }

    return [...packages].flatMap(([name, version]) => {
      const words = new Set(changes.flatMap((c) => (packageOfChange(c) === name && files.some((f) => isWrittenIn(f.text, c)) ? [nameOf(c)] : [])))
      const users = files.filter((f) => new RegExp(`['"]${name}['"/]`).test(f.text))
      const user = users.find((f) => this.hasNew(dirname(f.fileName), name)) ?? users[0]
      if (words.size === 0 || user === undefined) return []
      const list = [...words].slice(0, 5).map((w) => `\`${w}\``).join(', ')
      const line = user.text.slice(0, user.text.search(new RegExp(`['"]${name}['"/]`))).split('\n').length

      return [{ fileName: user.fileName, line, message: `\`${name}\` is installed as ${version}, where old and new uses of ${list}${words.size > 5 ? ' …' : ''} look alike, so none was changed. Written for 0.60: nothing to do. Written for an older version: ${PUT_BACK}: ${command}` }]
    })
  }

  /** Whether the copy of a package that a directory gets is a new one: in a monorepo two packages can have different ones. */
  hasNew(directory: string, pkg: string): boolean {
    for (let dir = directory; ; dir = dirname(dir)) {
      const manifest = join(dir, 'node_modules', pkg, 'package.json')
      if (existsSync(manifest)) return this.isNew(manifest)
      if (dirname(dir) === dir) return false
    }
  }

  /** 0.60.0-rc.1 has the names of 0.60.0. */
  private hasNewNames(version: string): boolean {
    const parts = (v: string): number[] => v.split(/[-+]/)[0]!.split('.').map(Number)
    const [a, b] = [parts(version), parts(this.since)]
    const at = b.findIndex((n, i) => n !== a[i])

    return at === -1 || a[at]! > b[at]!
  }

  private near(directory: string): Package | undefined {
    if (this.byDirectory.has(directory)) return this.byDirectory.get(directory)
    const own = manifestAt(join(directory, 'package.json'))
    const above = dirname(directory)
    // A `package.json` without a name (`{ "type": "module" }`) belongs to the package above it.
    let found: Package | undefined
    if (own.name !== undefined) found = { name: own.name, ...(own.version !== undefined && { version: own.version }) }
    else if (above !== directory) found = this.near(above)
    this.byDirectory.set(directory, found)

    return found
  }
}

export function packageOfChange(change: NameChange): string {
  return change.op === 'module' ? change.from.split('/').slice(0, 2).join('/') : change.pkg
}

function nameOf(change: NameChange): string {
  return change.op === 'args' ? change.fn : change.from
}

function isWrittenIn(text: string, change: NameChange): boolean {
  // Style names are renamed with every version.
  if (change.op === 'css') return false
  // The accessor kept its name: only a comparison with `null` can be an old use.
  if (change.op === 'empty') return new RegExp(`\\b${change.from}\\b[^\\n]*\\bnull\\b`).test(text)

  return new RegExp(`(?<![\\w$])${nameOf(change)}(?![\\w$])`).test(text)
}
