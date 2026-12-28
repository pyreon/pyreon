import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadTs } from '../../typescript'
import type { ByHand, ProjectCodemod, ProjectFile } from '../types'
import { renameNames } from './engine'
import { Installed, packageOfChange } from './installed'
import { NAME_CHANGES, type NameChange } from './names'
import type { Place } from './places'
import { programOf, unresolvedImports } from './project'

const SOURCE = /\.[mc]?[jt]sx?$/
/** The first version with the new names. */
const SINCE = '0.60.0'
const STYLES = /\.(?:css|scss|sass|less|pcss)$/

/**
 * 0.60 has one name per concept: `pending`, `error`, `…Ms`, `dispose`, `by`, `serialize` and so on (`names.ts` is the list).
 *
 * The word alone says nothing (`timeout` is a name in many libraries), so this one reads the project's types, which are the
 * ones of the version it upgrades FROM: `pyreon upgrade` runs before the new packages are installed. What the types do not
 * decide is listed with its line.
 */
export const oneName: ProjectCodemod = {
  id: 'one-name-per-concept',
  package: '@pyreon/core',
  alsoMigrates: [...new Set(NAME_CHANGES.map((c) => packageOfChange(c) as `@pyreon/${string}`))],
  introducedIn: SINCE,
  description:
    'Rename options, results and types to the one name each concept has now (`pending`, `error`, `timeoutMs`, `dispose`, `by`, `serialize`, `--pyreon-…`), found by their type and never by the word alone.',
  note: "An old name in a plain string, such as `read('isSubmitting')`, is not looked at: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept",
  matches: (p) => SOURCE.test(p) || STYLES.test(p),
  transformProject: (root, files, command) => migrate(root, files, NAME_CHANGES, command),
}

export function migrate(root: string, files: readonly ProjectFile[], changes: readonly NameChange[], command: string): ReturnType<ProjectCodemod['transformProject']> {
  const next = new Map<string, string>()
  const byHand: ({ path: string } & ByHand)[] = []
  const installed = new Installed(SINCE)
  // A property name is renamed as it is written, so the installed version does not matter here.
  const css = changes.filter((c) => c.op === 'css' && usesPackage(root, files, c.pkg))
  for (const file of files) {
    const text = renameCss(file.source, css)
    if (text !== file.source) next.set(file.path, text)
    for (const place of cssParts(file.source, css)) byHand.push({ path: file.path, ...place })
  }
  const sources = files.filter((f) => SOURCE.test(f.path))
  if (sources.some((f) => f.source.includes('@pyreon/')) && sources.some((f) => mentions(f.source, changes))) {
    const names = new Map(sources.map((f) => [join(root, f.path), f.path]))
    const contents = new Map(sources.map((f) => [join(root, f.path), next.get(f.path) ?? f.source]))
    const typescript = loadTs('one-name-per-concept')
    const project = programOf(typescript, root, contents)
    const toDo = installed.toDo(changes, project.program)
    const targets = [...names.keys()].flatMap((name) => project.program.getSourceFile(name) ?? [])
    const unresolved = unresolvedImports(typescript, project, targets, {
      isNew: (path) => toDo.some((c) => c.op === 'module' && c.to === path),
      command,
      isRaised: (path, file) => installed.hasNew(dirname(file), path.split('/').slice(0, 2).join('/')),
    })
    const out = renameNames({ ts: typescript, program: project.program, files: targets, changes: toDo, isNew: installed.isNew, declares: (file, pkg) => declares(root, file, pkg) })
    for (const f of out.files) next.set(names.get(f.fileName)!, f.next)
    byHand.push(...[...unresolved, ...installed.unclear(targets, changes, project.program, command), ...out.byHand].map((n) => ({ path: names.get(n.fileName)!, line: n.line, message: `${n.message}${seenIn(n, names)}` })))
  }

  return { files: [...next].map(([path, text]) => ({ path, next: text })), byHand: inOrder(byHand) }
}

/** The places one change does for: all of them up to three, or the first three and how many there are. */
function seenIn({ seenIn: spots = [] }: Place, names: ReadonlyMap<string, string>): string {
  if (spots.length === 0) return ''
  const list = inOrder(spots.map((s) => ({ path: names.get(s.fileName)!, line: s.line, message: '' }))).map((s) => `${s.path}:${s.line}`)
  if (list.length === 1) return `. Seen in ${list[0]}`

  return `. Seen in ${list.length} places: ${list.slice(0, 3).join(', ')}${list.length > 3 ? ' …' : ''}`
}

function inOrder(places: readonly ({ path: string } & ByHand)[]): ({ path: string } & ByHand)[] {
  return [...places].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line))
}

/** Read as text: the `package.json` of a template (`"name": "{{name}}"`, `{{#if}}`) need not be JSON. */
function manifestHas(path: string, pkg: string): boolean {
  return existsSync(path) && new RegExp(`"${pkg}"\\s*:`).test(readFileSync(path, 'utf8'))
}

/** Whether the project has a package: it is a dependency, a file names it, or `@pyreon/meta` brings it. */
function usesPackage(root: string, files: readonly ProjectFile[], pkg: string): boolean {
  const named = new RegExp(`${pkg}(?![\\w-])|@pyreon/meta(?![\\w-])`)

  return manifestHas(join(root, 'package.json'), pkg) || manifestHas(join(root, 'package.json'), '@pyreon/meta') || files.some((f) => named.test(f.source))
}

/** Whether the `package.json` a file belongs to has the package: a strict `node_modules` finds nothing else. */
function declares(root: string, file: string, pkg: string): boolean {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return manifestHas(join(dir, 'package.json'), pkg)
    if (dir === root || dirname(dir) === dir) return true
  }
}

/** `--pcal-accent` → `--pyreon-calendar-accent`, in style sheets and in strings. A row that ends in `-` is a whole prefix. */
export function renameCss(source: string, changes: readonly NameChange[]): string {
  let out = source
  for (const c of changes) if (c.op === 'css' && out.includes(c.from)) out = out.replaceAll(new RegExp(`(?<![\\w-])${c.from}${c.from.endsWith('-') ? '' : '(?![\\w-])'}`, 'g'), c.to)

  return out
}

/** `'--stagger-' + name`: the start of a renamed property, put together somewhere else. */
function cssParts(source: string, changes: readonly NameChange[]): ByHand[] {
  const names = changes.flatMap((c) => (c.op === 'css' && !c.from.endsWith('-') ? [c] : []))
  if (names.length === 0) return []

  return [...source.matchAll(/(?<![\w-])--\w[\w-]*-(?![\w-])/g)].flatMap((m) => {
    const made = names.filter((c) => c.from.startsWith(m[0]))
    if (made.length === 0) return []
    const list = made.map((c) => `\`${c.from}\` is \`${c.to}\``).join(', ')

    return [{ line: source.slice(0, m.index).split('\n').length, message: `\`${m[0]}\` is put together with something: if it makes a property of ${made[0]!.pkg}, ${list} now` }]
  })
}

function mentions(source: string, changes: readonly NameChange[]): boolean {
  return changes.some((c) => c.op !== 'css' && source.includes(c.op === 'args' ? c.fn : c.from))
}
