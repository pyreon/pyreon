#!/usr/bin/env bun
/**
 * One name per concept: fails when a public type of a package calls something by a name that is not the one the other
 * packages use.
 *
 *   bun scripts/check-one-name.ts
 *
 * It follows the exports of every published package from its entries, reads the members of the exported types and of the
 * types they use, and checks them against RULES. It also checks the list of renamed names: the old one is gone and the new
 * one is there, for CSS properties in all of the source. Syntax only, no type checker, so it takes a second.
 *
 * A name that a standard or a well-known library gave us stays: add it to ALLOWED with the reason. "We already have it" is
 * no reason.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { NAME_CHANGES, type NameChange } from '../packages/tools/cli/src/codemods/one-name/names'

const REPO = join(import.meta.dirname, '..')
const NAMES = 'packages/tools/cli/src/codemods/one-name/names.ts'

export interface Member {
  pkg: string
  /** The type, class or function; `Outer.prop` for an inline type of `prop`, as in names.ts. */
  owner: string
  /** `''` for the export itself. */
  name: string
  /** The text of its type. */
  type: string
  file: string
  line: number
}

interface Rule {
  /** The names of one concept that are not ITS name. */
  match: (m: Member) => boolean
  say: string
}

const word = (names: string): RegExp => new RegExp(`^(?:${names})$`)
const givesBoolean = (m: Member): boolean => /\bboolean\b/.test(m.type)

const RULES: readonly Rule[] = [
  {
    match: (m) => (word('loading|busy|is(?:Loading|Pending|Fetching|Busy|Submitting|Uploading|Saving|SigningIn|Sending|Processing)').test(m.name) && givesBoolean(m)),
    say: 'something that is on its way is `pending`',
  },
  {
    match: (m) => /^(?!on|is|has|show|to)[a-z]\w*Error$/.test(m.name) && /^(?:Signal|Computed|ReadonlySignal|Accessor)\b|^\(\) => (?!void|boolean)/.test(m.type),
    say: 'what went wrong is `error`',
  },
  { match: (m) => m.name === 'error' && /\bnull\b/.test(m.type), say: '`error` is `undefined` when nothing went wrong, not `null`' },
  {
    match: (m) => word('timeout|interval|debounce|throttle|\\w+(?:Timeout|Interval|Debounce|Throttle|Backoff)|(?:max|min)?(?:[Dd]elay|[Bb]ackoff)|\\w+Delay|maxAge|window|ttl').test(m.name) && /^\(?number\b|\| *number\b|^(?:MaybeAccessor|Accessor|Signal|ReadonlySignal|Computed)<[^<>]*\bnumber\b/.test(m.type),
    say: 'a number of milliseconds ends in `Ms`',
  },
  { match: (m) => m.name === 'destroy' || (m.name === 'teardown' && m.type.startsWith('()')), say: 'an object lets go of what it holds with `dispose()`' },
  { match: (m) => word('rowId|itemKey|rowKey|keyFn|keyBy|keyExtractor|getKey|getId|idKey').test(m.name), say: 'which item is which is told with `by`' },
  { match: (m) => word('serializer|deserializer').test(m.name), say: 'to text and back is `serialize` and `deserialize`' },
  { match: (m) => word('(?:is)?[Aa]vailable|isSupported').test(m.name), say: 'whether the device can do it is `supported()`' },
  {
    match: (m) => m.name === '' && word('SignalLike|ReadableSignal|WritableSignal|ReactiveSource|ValueOrSignal|ValueOrGetter|MaybeGetter|MaybeSignal').test(m.owner) && m.pkg !== '@pyreon/reactivity',
    say: 'a cell is `Signal<T>`, one to read is `ReadonlySignal<T>`, a value or a getter is `MaybeAccessor<T>`, all from `@pyreon/reactivity`',
  },
  { match: (m) => m.name === '' && m.pkg !== '@pyreon/core' && /^['| ]*(?:light|dark)['| ]+(?:light|dark)'$/.test(m.type), say: 'light or dark is `ColorMode` of `@pyreon/core`' },
  {
    match: (m) => m.pkg === '@pyreon/hooks' && /^Use\w+Result$/.test(m.owner) && m.name !== '' && !/=>|^(?:Readonly)?Signal\b|^Computed\b/.test(m.type),
    say: 'what a hook knows is read with a call: `() => T`',
  },
]

/** `package owner.name` (or `package *.name` for every type of a package) → why it keeps its name. */
export const ALLOWED: Readonly<Record<string, string>> = {
  '@pyreon/query *.isPending': "TanStack Query's name, next to `pending`",
  '@pyreon/query *.isLoading': "TanStack Query's name, next to `pending`",
  '@pyreon/query *.isFetching': "TanStack Query's name, next to `pending`",
  '@pyreon/calendar Calendar.isPending': 'asks about one event by its key, like `isEditing(key)`',
  '@pyreon/hooks UseGeolocationOptions.timeout': '`PositionOptions` of the web platform',
  '@pyreon/auth SessionOptions.maxAge': 'seconds, as in a cookie and a JWT',
  '@pyreon/auth sessionCookie.maxAge': "seconds, the cookie's `Max-Age`",
  '@pyreon/auth VerifyOptions.maxAge': "seconds, OpenID Connect's `max_age`",
  '@pyreon/storage CookieOptions.maxAge': "seconds, the cookie's `Max-Age`",
  '@pyreon/zero CorsConfig.maxAge': 'seconds, `Access-Control-Max-Age`',
  '@pyreon/zero HstsConfig.maxAge': 'seconds, the `max-age` of `Strict-Transport-Security`',
  '@pyreon/zero CookieAttributes.maxAge': "seconds, the cookie's `Max-Age`",
  '@pyreon/zero PreviewOptions.maxAge': "seconds, the cookie's `Max-Age`",
  '@pyreon/zero ServerIslandSignatureOptions.maxAge': 'seconds, as the `Cache-Control` it goes with',
  '@pyreon/zero SessionOptions.maxAge': "seconds, the cookie's `Max-Age`",
  '@pyreon/zero ImageRegistryOptions.keyBy': 'how the keys of the registry are made, not which item is which',
  '@pyreon/zero FileRoute.isLoading': 'whether the file is a `_loading` file',
  '@pyreon/zero RobotsRule.crawlDelay': "seconds, `Crawl-delay` of robots.txt",
  '@pyreon/router Router.destroy': 'the native route tests end a router by this name: both change together',
  '@pyreon/zero Session.destroy': 'ends the session of the visitor, the name session libraries use',
  '@pyreon/charts AverageProps.window': 'how many points one average takes in',
  '@pyreon/auth verifyTotp.window': 'how many steps of the clock, as in RFC 6238',
  '@pyreon/auth verifyTotpWithMigration.window': 'how many steps of the clock, as in RFC 6238',
  '@pyreon/core LifecycleHooks.error': 'the handlers of the error hook, not an error',
  '@pyreon/table TableState.rowId': 'gives the id of a row, the one that the option computes',
  '@pyreon/table TableStateOptions.rowId': 'the native plugin of the package reads the option by this name: both change together',
  '@pyreon/atlas FakeQueryResult.isPending': 'stands in for a query result, with its names',
  '@pyreon/atlas FakeQueryResult.isLoading': 'stands in for a query result, with its names',
  '@pyreon/atlas FakeQueryResult.isFetching': 'stands in for a query result, with its names',
  '@pyreon/virtual VirtualMoreSource.isFetching': "an infinite query fits it as it is, so it has TanStack Query's name",
  '@pyreon/native-compiler AppModuleTypecheckEnv.available': 'whether the toolchain is installed',
  '@pyreon/schedule Recurrence.interval': "every N days or weeks, iCalendar's `INTERVAL`",
}

// ---- the public types of a package ------------------------------------------------------------------------------------

interface Module {
  file: string
  text: string
  /** Exported name → its declaration here, or where it comes from. */
  own: Map<string, any>
  from: Map<string, { module: string; name: string }>
  stars: string[]
  declared: Map<string, any>
  imported: Map<string, { module: string; name: string }>
}

const modules = new Map<string, Module | undefined>()

function resolveModule(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) return undefined
  const base = resolve(dirname(from), specifier.replace(/\.js$/, ''))

  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(f))
}

/** `import { a as b } from './x'` and `const`/`type`/`class`… of the module, by local name. */
function locals(body: readonly any[]): { declared: Map<string, any>; imported: Map<string, { module: string; name: string }> } {
  const declared = new Map<string, any>()
  const imported = new Map<string, { module: string; name: string }>()
  for (const statement of body) {
    if (statement.type === 'ImportDeclaration') {
      for (const s of statement.specifiers ?? []) imported.set(s.local.name, { module: statement.source.value, name: s.imported?.name ?? 'default' })
      continue
    }
    const declaration = statement.type.startsWith('Export') ? statement.declaration : statement
    if (declaration?.type === 'VariableDeclaration') for (const d of declaration.declarations) if (d.id?.name) declared.set(d.id.name, d)
    // The first overload has the documented signature.
    if (declaration?.id?.name && !declared.has(declaration.id.name)) declared.set(declaration.id.name, declaration)
  }

  return { declared, imported }
}

function read(file: string): Module | undefined {
  if (modules.has(file)) return modules.get(file)
  const text = readFileSync(file, 'utf8')
  const { program } = parseSync(file, text)
  const body = program.body as readonly any[]
  const { declared, imported } = locals(body)
  const out: Module = { file, text, own: new Map(), from: new Map(), stars: [], declared, imported }
  modules.set(file, out)
  const give = (name: string, local: string, source: string | undefined): void => {
    const via = source === undefined ? imported.get(local) : { module: source, name: local }
    if (via) out.from.set(name, via)
    else if (declared.has(local)) out.own.set(name, declared.get(local))
  }
  for (const statement of body) {
    if (statement.type === 'ExportAllDeclaration' && !statement.exported) out.stars.push(statement.source.value)
    if (statement.type !== 'ExportNamedDeclaration') continue
    for (const s of statement.specifiers ?? []) give(s.exported.name, s.local.name, statement.source?.value)
    const names = statement.declaration?.type === 'VariableDeclaration' ? statement.declaration.declarations.map((d: any) => d.id?.name) : [statement.declaration?.id?.name]
    for (const name of names) if (name) give(name, name, undefined)
  }

  return out
}

/** Every export of a module that is declared in the same package. */
function exportsOf(file: string, seen: Set<string>): Map<string, { module: Module; node: any }> {
  const out = new Map<string, { module: Module; node: any }>()
  const module = seen.has(file) ? undefined : read(file)
  if (module === undefined) return out
  seen.add(file)
  for (const [name, node] of module.own) out.set(name, { module, node })
  for (const [name, via] of module.from) {
    const target = resolveModule(file, via.module)
    const found = target && exportsOf(target, new Set(seen)).get(via.name)
    if (found) out.set(name, found)
  }
  for (const star of module.stars) {
    const target = resolveModule(file, star)
    if (target) for (const [name, found] of exportsOf(target, new Set(seen))) if (!out.has(name)) out.set(name, found)
  }

  return out
}

const MEMBERS = new Set(['TSPropertySignature', 'TSMethodSignature', 'PropertyDefinition', 'MethodDefinition', 'TSAbstractPropertyDefinition', 'TSAbstractMethodDefinition', 'AccessorProperty'])

/** `old`, and `'old'` too: both are read as `x.old`. */
const nameOf = (member: any): string | undefined => member.key?.name ?? (typeof member.key?.value === 'string' ? member.key.value : undefined)

/** What a user of the package cannot reach, or what is no type. */
const isHidden = (member: any): boolean => member.accessibility === 'private' || member.key?.type === 'PrivateIdentifier' || nameOf(member)?.startsWith('_') === true

interface Found {
  member(owner: string, node: any): void
  reference(name: string): void
}

/** Values are not read, only types: a body, an initializer and a default are left out. */
function isType(key: string, child: unknown): child is object {
  if (child === null || typeof child !== 'object') return false
  if (key === 'init' || key === 'key' || key === 'right' || key === 'decorators') return false
  const { type } = child as { type?: string }

  return type !== 'BlockStatement' && (key !== 'value' || /Function/.test(type ?? ''))
}

/** The type a node names: `Foo` in `x: Foo` and in `extends Foo`. */
function namedType(node: any): string | undefined {
  if (node.type === 'TSTypeReference' && node.typeName?.type === 'Identifier') return node.typeName.name

  return node.type === 'TSInterfaceHeritage' && node.expression?.type === 'Identifier' ? node.expression.name : undefined
}

/** Walk the types of a declaration: each member with its owner, and the names of the types it uses. */
function walkTypes(node: any, owner: string, found: Found): void {
  if (Array.isArray(node)) {
    for (const n of node) walkTypes(n, owner, found)

    return
  }
  if (typeof node?.type !== 'string') return
  if (MEMBERS.has(node.type)) {
    const name = nameOf(node)
    if (isHidden(node) || name === undefined || name === 'constructor') return
    found.member(owner, node)
    owner = `${owner}.${name}`
  }
  const type = namedType(node)
  if (type !== undefined) found.reference(type)
  for (const [key, child] of Object.entries(node)) if (isType(key, child)) walkTypes(child, owner, found)
}

/** The declaration a type name of a module stands for, when it is in the same package. */
function declarationOf(module: Module, name: string): { module: Module; node: any } | undefined {
  const node = module.declared.get(name)
  if (node) return { module, node }
  const via = module.imported.get(name)
  const target = via && resolveModule(module.file, via.module)

  return target ? exportsOf(target, new Set()).get(via!.name) : undefined
}

function typeText(module: Module, member: any): string {
  const annotation = member.typeAnnotation?.typeAnnotation
  if (annotation) return module.text.slice(annotation.start, annotation.end)
  // A method: its signature.
  const result = (member.returnType ?? member.value?.returnType)?.typeAnnotation

  return `() => ${result ? module.text.slice(result.start, result.end) : 'void'}`
}

export function publicMembers(root: string): Member[] {
  const out = new Map<string, Member>()
  for (const { name: pkg, entries } of published(root)) {
    const seen = new Set<any>()
    const visit = (name: string, { module, node }: { module: Module; node: any }): void => {
      if (seen.has(node)) return
      seen.add(node)
      const add = (owner: string, member: string, type: string, at: number): void => {
        const key = `${pkg} ${owner}.${member}`
        if (!out.has(key)) out.set(key, { pkg, owner, name: member, type, file: relative(root, module.file), line: module.text.slice(0, at).split('\n').length })
      }
      const alias = node.type === 'TSTypeAliasDeclaration' ? module.text.slice(node.typeAnnotation.start, node.typeAnnotation.end) : ''
      add(name, '', alias, node.start)
      const used: string[] = []
      walkTypes(node, name, { member: (owner, m) => add(owner, nameOf(m)!, typeText(module, m), m.start), reference: (type) => used.push(type) })
      for (const type of used) {
        const found = declarationOf(module, type)
        if (found && !exported.has(found.node)) visit(type, found)
      }
    }
    const exports = entries.map((entry) => exportsOf(entry, new Set()))
    const exported = new Set(exports.flatMap((m) => [...m.values()].map((e) => e.node)))
    for (const each of exports) for (const [name, found] of each) visit(name, found)
  }

  return [...out.values()]
}

/** Every package that is published, with the source of its entries. */
function published(root: string): { name: string; entries: string[]; source: string }[] {
  const out: { name: string; entries: string[]; source: string }[] = []
  for (const category of readdirSync(join(root, 'packages'))) {
    for (const dir of readdirSync(join(root, 'packages', category), { withFileTypes: true })) {
      const manifest = join(root, 'packages', category, dir.name, 'package.json')
      if (!dir.isDirectory() || !existsSync(manifest)) continue
      const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; private?: boolean; exports?: Record<string, { bun?: unknown } | string | null> }
      // The compat layers have the names of the framework they stand in for.
      if (pkg.private || pkg.name.endsWith('-compat')) continue
      const entries = Object.entries(pkg.exports ?? {})
        .filter(([subpath]) => !/internal|native-plugin/.test(subpath))
        .flatMap(([, target]) => (typeof target === 'object' && typeof target?.bun === 'string' ? [join(dirname(manifest), target.bun)] : []))
      out.push({ name: pkg.name, entries: entries.filter((f) => /\.tsx?$/.test(f) && existsSync(f)), source: join(dirname(manifest), 'src') })
    }
  }

  return out
}

// ---- the check ---------------------------------------------------------------------------------------------------------

export interface Finding {
  where: string
  message: string
}

const label = (m: Member): string => (m.name === '' ? m.owner : `${m.owner}.${m.name}`)

export function findOldNames(members: readonly Member[], allowed: Readonly<Record<string, string>> = ALLOWED): { findings: Finding[]; unused: string[] } {
  const used = new Set<string>()
  const findings: Finding[] = []
  for (const m of members) {
    const rule = RULES.find((r) => r.match(m))
    if (rule === undefined) continue
    const reason = [`${m.pkg} ${label(m)}`, `${m.pkg} *.${m.name}`].find((key) => allowed[key] !== undefined)
    if (reason) used.add(reason)
    else findings.push({ where: `${m.file}:${m.line}`, message: `${m.pkg} ${label(m)}: ${rule.say}` })
  }

  return { findings, unused: Object.keys(allowed).filter((key) => !used.has(key)) }
}

/** A renamed name that is still there under the old word, or a new one that nothing declares. */
export function findUnrenamed(members: readonly Member[], changes: readonly NameChange[] = NAME_CHANGES): Finding[] {
  const known = new Map(members.map((m) => [`${m.pkg} ${label(m)}`, m]))
  const out: Finding[] = []
  for (const c of changes) {
    if (c.op === 'export') {
      const old = known.get(`${c.pkg} ${c.from}`)
      if (old) out.push({ where: `${old.file}:${old.line}`, message: `${c.pkg} ${c.from} is \`${c.to}\` now` })
      else if (!known.has(`${c.toPkg ?? c.pkg} ${c.to}`)) out.push({ where: NAMES, message: `${c.toPkg ?? c.pkg} ${c.to} does not exist, but the list renames \`${c.from}\` to it` })
      continue
    }
    if ((c.op !== 'member' && c.op !== 'scale' && c.op !== 'call') || c.from === c.to) continue
    // A type that is not exported by name (`KineticStaggerProps`) is left to the codemod's own tests.
    const to = c.to.split('.')[0]
    const owners = c.owners.filter((o) => known.has(`${c.pkg} ${o}`))
    for (const o of owners) {
      const old = known.get(`${c.pkg} ${o}.${c.from}`)
      if (old) out.push({ where: `${old.file}:${old.line}`, message: `${c.pkg} ${o}.${c.from} is \`${c.to}\` now` })
    }
    // An owner may have the member from a type it extends: one of them has to declare it.
    const missing = owners.length > 0 && !owners.some((o) => known.has(`${c.pkg} ${o}.${to}`) || known.has(`${c.pkg} ${o}.${c.from}`))
    if (missing) out.push({ where: NAMES, message: `${c.pkg} ${owners.join(', ')}: none declares \`${to}\`, but the list renames \`${c.from}\` to it` })
  }

  return out
}

/** Text for a browser that names a property the list renames: `var(--stagger-index)`. */
export function findOldCss(root: string, changes: readonly NameChange[] = NAME_CHANGES): Finding[] {
  const css = changes.flatMap((c) => (c.op === 'css' ? [{ ...c, old: new RegExp(`(?<![\\w-])${c.from}${c.from.endsWith('-') ? '' : '(?![\\w-])'}`) }] : []))
  const out: Finding[] = []
  for (const { source } of published(root)) {
    for (const file of filesIn(source)) {
      const text = readFileSync(file, 'utf8')
      if (!text.includes('--')) continue
      text.split('\n').forEach((line, i) => {
        for (const c of css) if (c.old.test(line)) out.push({ where: `${relative(root, file)}:${i + 1}`, message: `\`${c.from}\` is \`${c.to}\` now` })
      })
    }
  }

  return out
}

function filesIn(dir: string): string[] {
  if (!existsSync(dir)) return []

  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'tests' || e.name === '__tests__' ? [] : filesIn(path)
    // The codemod itself has the old names.
    return /\.(?:tsx?|css)$/.test(e.name) && !/\.test\./.test(e.name) && !path.includes(dirname(NAMES)) ? [path] : []
  })
}

function main(): void {
  const members = publicMembers(REPO)
  const { findings, unused } = findOldNames(members)
  const all = [...findings, ...findUnrenamed(members), ...findOldCss(REPO)]
  for (const f of all) console.error(`  ${f.where}\n    ${f.message}`)
  for (const key of unused) console.error(`  ALLOWED "${key}" matches nothing: remove it`)
  if (all.length > 0 || unused.length > 0) {
    console.error(`\n[check-one-name] ${all.length} name(s) differ from the one the other packages use. Rename them, or add a name a standard gave us to ALLOWED in scripts/check-one-name.ts with the reason.`)
    process.exitCode = 1

    return
  }
  console.log(`[check-one-name] ${members.length} public names of ${new Set(members.map((m) => m.pkg)).size} packages, one name per concept`)
}

if (import.meta.main) main()
