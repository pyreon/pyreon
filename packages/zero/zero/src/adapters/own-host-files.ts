/**
 * What the app's OWN host files set: `_headers`, `netlify.toml`, `vercel.json`.
 *
 * Its file wins, path by path: where it sets a header, that is the one; on every
 * other path it is zero's. So no path is without a header because the app has a
 * rule for a different one.
 *
 * Framing is two headers. Where the file's policy has no `frame-ancestors`, the
 * `X-Frame-Options` of zero stays beside it. A list of origins has no such form,
 * so with an own policy it must stand in that policy: zero cannot write it
 * beside it, and without it the page would be open to all. The build stops and
 * prints the lines. It passes only when the list is there on every path: not for
 * the files of this build, but for one URL of every kind that the file's rules
 * and ours can tell apart (`urlKinds`).
 */
import { _readPath } from '@pyreon/router/internal'
import { globSegments, matchesServedPath, specificityOf } from '../route-globs'
import type { FrameHeaders, SecurityPlan } from '../security-headers'
import { frameAncestorsIn } from '../security-headers'
import { HostConfigError } from './host-config-error'
import type { Parts } from './host-paths'
import { CLOUDFLARE_FORMS, cloudflareRulePath, commonPaths, globOf, globParts, globTail, isEverything, isInOneForm, splatParts, splatPaths, splatPattern, splatsOf, sourceOfParts, startOf, urlKinds, vercelParts, vercelPattern, WRITTEN_FORMS } from './host-paths'

/** The two headers `frame` decides, the only ones that differ between paths. */
export const FRAMING = ['X-Frame-Options', 'Content-Security-Policy'] as const

const XFO = 'x-frame-options'
const CSP = 'content-security-policy'

// ─── Reading the files ──────────────────────────────────────────────────────

/** One line of the app's own host file: a header it sets, or (`null`) removes, on a path. */
export interface DeclaredHeader {
  path: string
  name: string
  value: string | null
  /** Only for some requests to the path: `has` and `missing` in `vercel.json`, a host name in a `_headers` path. */
  conditional?: true
  /** The path in the file, where `path` is the way zero writes it ({@link inWrittenForms}). */
  written?: string
}

/** The lines of a `_headers` file (`! Name` removes a header). */
export function declaredInHeadersFile(text: string): DeclaredHeader[] {
  const out: DeclaredHeader[] = []
  let path = '/*'
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:#|$)/.test(line)) continue
    const header = /^\s+([^\s:!]+)\s*:\s*(.*)$/.exec(line)
    const removed = /^\s+!\s*([^\s:]+)/.exec(line)
    if (header) out.push({ path, name: header[1] as string, value: (header[2] as string).trim() })
    else if (removed) out.push({ path, name: removed[1] as string, value: null })
    else if (/^\S/.test(line)) path = line.trim()
  }

  return out
}

/** The headers the `[[headers]]` tables of a `netlify.toml` set. */
export function declaredInNetlifyToml(text: string): DeclaredHeader[] {
  const out: DeclaredHeader[] = []
  const code = text.replace(/^\s*#.*$/gm, '')
  for (const rest of code.split(/^\s*\[\[\s*headers\s*\]\]/m).slice(1)) {
    const table = rest.split(/^\s*\[(?!\s*headers\.values\s*\])/m)[0] as string
    const path = /^\s*for\s*=\s*["'](.*?)["']/m.exec(table)?.[1] ?? '/*'
    const entries = table.matchAll(/(?:^|[{,])\s*["']?([A-Za-z][\w-]*)["']?\s*=\s*("""[\s\S]*?"""|'''[\s\S]*?'''|"[^"\n]*"|'[^'\n]*')/gm)
    for (const entry of entries) {
      if (entry[1] === 'for') continue
      const value = (entry[2] as string).replace(/^("""|'''|"|')|("""|'''|"|')$/g, '')
      out.push({ path, name: entry[1] as string, value: value.replace(/\s+/g, ' ').trim() })
    }
  }

  return out
}

/** The headers the `headers` and `routes` lists of a `vercel.json` set. */
export function declaredInVercelJson(text: string): DeclaredHeader[] {
  let config: {
    headers?: { source?: string; has?: unknown; missing?: unknown; headers?: { key?: string; value?: string }[] }[]
    routes?: { src?: string; headers?: Record<string, string> }[]
  } | null
  try {
    config = JSON.parse(text)
  } catch {
    // Vercel refuses the deploy itself, with a better message.
    return []
  }

  return [
    ...(config?.headers ?? []).flatMap(({ source = '', has, missing, headers = [] }) =>
      headers.map(
        (h): DeclaredHeader => ({
          path: source,
          name: h.key ?? '',
          value: h.value ?? '',
          ...(has === undefined && missing === undefined ? {} : { conditional: true }),
        }),
      ),
    ),
    ...(config?.routes ?? []).flatMap(({ src = '', headers = {} }) =>
      Object.entries(headers).map(([name, value]) => ({ path: src.startsWith('^') ? src : `^${src}$`, name, value })),
    ),
  ].filter((h) => h.name !== '')
}

/**
 * The lines for a host that does not say how it compares names. One that is in neither of the two forms, as `/caf%c3%a9`, may
 * be for the pages of both, or for none.
 */
const inWrittenForms = (declared: readonly DeclaredHeader[]): DeclaredHeader[] =>
  declared.flatMap((line) =>
    isInOneForm(line.path)
      ? [line]
      : [...new Set(WRITTEN_FORMS.map((write) => write(line.path)))].map((path) => ({ ...line, path, written: line.path, conditional: true })),
  )

// ─── One host file ──────────────────────────────────────────────────────────

/** A host file of the app: what it says, how its host reads it, and how a rule is written in it. */
export interface OwnHostFile {
  name: string
  declared: readonly DeclaredHeader[]
  pattern: (path: string) => RegExp
  /** The same path as parts, for {@link urlKinds}. `null`: it has an expression zero does not read. */
  parts: (path: string) => readonly Parts[] | null
  /** What is known of a path with such an expression. */
  startOf: (path: string) => { start: string; parts: readonly Parts[] }
  /**
   * The forms of an address: a rule is for the one it is written in. A host has a page at each, or does not say at which
   * one. Vercel says it, so one `source` is for all, and there the names are as a person reads them.
   */
  addresses: readonly ((path: string) => string)[]
  /** Whether a page can have this address. */
  isAddress: (url: string) => boolean
  /** The path of a rule as the host reads it. */
  read: (path: string) => string
  /** The host serves a page at `/a/index.html` and `/a.html` too. Elsewhere those lead to `/a`. */
  fileNames: boolean
  /** Of two rules that set one header the last alone counts (Vercel). Elsewhere both may. */
  lastWins?: boolean
  /** Where pasted rules go, and what stands between two of them. */
  paste: { at: string; between: string }
  /** The paths of a rule for all pages of `glob`. */
  paths: (glob: string) => string[]
  /** The paths of a rule for `parts` and nothing else. */
  exact: (parts: Parts) => string[]
  /** A rule that sets the CSP of `path`. `instead`: in place of what the rules above it set, where they would add up. */
  rule: (path: string, policy: string, instead: boolean) => string
}

/** {@link splatPaths} without `/a/` beside `/a/*`, which covers it, and with the names of the files where the host has them. */
function fewestPaths(glob: string, fileNames: boolean): string[] {
  const names = globParts(glob, fileNames)
    .slice(2)
    .flatMap((parts) => splatPaths('', globOf(parts)))
    .filter((path) => !path.endsWith('/'))
  const all = [...splatPaths('', glob), ...names]

  return all.filter((path) => !all.some((other) => other !== path && other.endsWith('/*') && path.startsWith(other.slice(0, -1))))
}

const asItIs = (text: string): string => text
const always = (): boolean => true

/** How the paths of `_headers` and `netlify.toml` are read and written. */
const splats = ({ read, addresses, isAddress }: Pick<OwnHostFile, 'read' | 'addresses' | 'isAddress'>) => ({
  read,
  addresses,
  isAddress,
  pattern: (path: string): RegExp => splatPattern(read(path)),
  parts: (path: string): readonly Parts[] | null => {
    const parts = splatParts(read(path))

    return parts === null ? null : [parts]
  },
  startOf: (path: string) => startOf(read(path), asItIs),
  exact: splatsOf,
})

const CLOUDFLARE_SPLATS = splats({ read: cloudflareRulePath, addresses: CLOUDFLARE_FORMS, isAddress: always })
const OTHER_SPLATS = splats({ read: asItIs, addresses: WRITTEN_FORMS, isAddress: isInOneForm })

export const headersFile = (text: string, dialect: 'cloudflare' | 'portable'): OwnHostFile => ({
  ...(dialect === 'cloudflare' ? CLOUDFLARE_SPLATS : OTHER_SPLATS),
  name: '_headers',
  declared: dialect === 'cloudflare' ? declaredInHeadersFile(text) : inWrittenForms(declaredInHeadersFile(text)),
  fileNames: dialect === 'portable',
  paste: { at: 'the end of _headers', between: '\n' },
  paths: (glob) => fewestPaths(glob, dialect === 'portable'),
  // Cloudflare sends what every matching rule sets; `!` takes back the ones above.
  rule: (path, policy, instead) =>
    `${path}\n${instead && dialect === 'cloudflare' ? '  ! Content-Security-Policy\n' : ''}  Content-Security-Policy: ${policy}`,
})

export const netlifyTomlFile = (text: string): OwnHostFile => ({
  ...OTHER_SPLATS,
  name: 'netlify.toml',
  declared: inWrittenForms(declaredInNetlifyToml(text)),
  fileNames: true,
  paste: { at: 'the end of netlify.toml', between: '\n' },
  paths: (glob) => fewestPaths(glob, true),
  rule: (path, policy) =>
    `[[headers]]\n  for = ${JSON.stringify(path)}\n  [headers.values]\n    Content-Security-Policy = ${JSON.stringify(policy)}`,
})

export const vercelJsonFile = (text: string): OwnHostFile => ({
  name: 'vercel.json',
  declared: declaredInVercelJson(text),
  pattern: vercelPattern,
  parts: vercelParts,
  startOf: (path) => startOf(path, _readPath),
  addresses: [asItIs],
  isAddress: always,
  read: asItIs,
  fileNames: true,
  lastWins: true,
  paste: { at: 'the end of `headers` in vercel.json', between: ',\n' },
  paths: (glob) => [`/(${globTail('', glob)})`],
  exact: (parts) => [sourceOfParts(parts)],
  rule: (source, policy) => JSON.stringify({ source, headers: [{ key: 'Content-Security-Policy', value: policy }] }),
})

// ─── All of them ────────────────────────────────────────────────────────────

/** One line of the app's files. */
interface OwnLine extends DeclaredHeader {
  file: OwnHostFile
  on: RegExp
  /** What its path is for, as parts. */
  parts: readonly Parts[]
  /** The path cannot be read: `parts` and this say where it may be for more than it is. */
  start?: string
}

/**
 * Who decides framing at a URL: `theirs`, a policy with `frame-ancestors`;
 * `bare`, a policy of theirs without it (for some requests is enough); `ours`,
 * no policy of theirs.
 */
type Framing = 'ours' | 'theirs' | 'bare'

/** What the app's own host files set, of the headers zero writes. Names are in lower case. */
export interface OwnHeaders {
  /** The headers they set on any path. */
  names: ReadonlySet<string>
  /** The ones they set on every path, for every request. */
  everywhere: ReadonlySet<string>
  /** Whether each policy they have decides framing, and every path has one. */
  framed: boolean
  /** The lines that set (or, on Cloudflare, remove) a header, in the order of the files. */
  lines: readonly OwnLine[]
  /** The values a file at `url` gets from them, in the order of the files. */
  valuesAt: (url: string, name: string) => string[]
  /** `worst`: for every URL of the kind of `url`, so a line that cannot be read counts where it may be bare, and never as `theirs`. */
  framing: (url: string, worst?: boolean) => Framing
}

const hasAncestors = ({ value }: DeclaredHeader): boolean => frameAncestorsIn(value) !== null

/** Whether zero knows for which requests the line is. */
const isCertain = (line: OwnLine): boolean => line.start === undefined && line.conditional !== true

/** Whether the line is for a URL of the kind of `url`, or may be. */
const mayMatch = (line: OwnLine, url: string): boolean => (line.start === undefined ? line.on.test(url) : url.startsWith(line.start))

/** `/a` and a condition for `https://a.example/a`, a rule for one host name. */
const withoutHost = (line: DeclaredHeader): DeclaredHeader => {
  const path = line.path.replace(/^https?:\/\/[^/]*/i, '')

  return path === line.path ? line : { ...line, path: path || '/', conditional: true }
}

function combine(hostFiles: readonly OwnHostFile[], ours: ReadonlySet<string>, known: ReadonlySet<string> = new Set()): OwnHeaders {
  const lines = hostFiles.flatMap((file) =>
    file.declared
      .filter(({ name }) => ours.has(name.toLowerCase()))
      .map((line): OwnLine => {
        const { conditional, path } = withoutHost(line)
        const read = {
          ...line,
          ...(conditional === true ? { conditional } : {}),
          name: line.name.toLowerCase(),
          file,
          on: file.pattern(path),
        }
        // A known one is made of our globs, which are told apart anyway.
        const parts = file.parts(path) ?? (known.has(path) ? [] : null)

        return parts === null ? { ...read, ...file.startOf(path) } : { ...read, parts }
      }),
  )
  const setting = lines.filter(({ value }) => value !== null)
  const policies = lines.filter(({ name }) => name === CSP)
  const everywhere = new Set(setting.filter(({ parts, conditional }) => conditional !== true && parts.some(isEverything)).map(({ name }) => name))

  return {
    names: new Set(setting.map(({ name }) => name)),
    everywhere,
    framed: everywhere.has(CSP) && policies.every(hasAncestors),
    lines,
    valuesAt: (url, name) => {
      let values: string[] = []
      for (const line of lines) {
        if (line.name !== name || line.conditional === true || !line.on.test(url)) continue
        if (line.value === null) values = []
        else values = line.file.lastWins === true ? [line.value] : [...values, line.value]
      }

      return values
    },
    framing: (url, worst = false) => {
      let now: Framing = 'ours'
      for (const line of policies) {
        if (!(worst ? mayMatch(line, url) : line.on.test(url))) continue
        if (hasAncestors(line)) now = line.conditional === true || (worst && !isCertain(line)) ? now : 'theirs'
        else if (line.value === null || line.file.lastWins === true || now !== 'theirs') now = 'bare'
      }

      return now
    },
  }
}

export const NO_OWN_HEADERS: OwnHeaders = combine([], new Set())

/** One form of the addresses of a key's pages: the base path of the app, and the key for the rest. */
interface Address {
  base: string
  glob: string
}

const wholeGlob = ({ base, glob }: Address): string => `${base}${glob}`

/** The forms of `glob` at the host of `file`. */
function addressesOf(file: OwnHostFile, base: string, glob: string): Address[] {
  const all = file.addresses.map((write) => ({ base: write(base), glob: write(glob) }))

  return all.filter((one, i) => all.findIndex((other) => wholeGlob(other) === wholeGlob(one)) === i)
}

const isAt = ({ base, glob }: Address, url: string): boolean =>
  (url === base || url.startsWith(`${base}/`)) && matchesServedPath(glob, url.slice(base.length), globSegments)

/** Whether `url` is a page of a key. */
const isUnder = ({ addresses }: { addresses: readonly Address[] }, url: string): boolean => addresses.some((address) => isAt(address, url))

export interface OwnFilesOptions {
  /** The host can give a header to every path or to none, so one the app sets for some is left to it on all. */
  allOrNone?: boolean
  /** Paths zero prints rules for that are expressions of our globs. */
  known?: readonly string[]
}

/** Read the app's files. Stops the build for a frame list they may lose, and warns about what they overrule. */
export function readOwnHeaders(plan: SecurityPlan, hostFiles: readonly OwnHostFile[], options: OwnFilesOptions = {}): OwnHeaders {
  const ours = [...plan.common.map(([name]) => name), ...FRAMING, 'Content-Security-Policy-Report-Only']
  const own = combine(hostFiles, new Set(ours.map((name) => name.toLowerCase())), new Set(options.known))
  if (options.allOrNone === true) warnForSomePaths(own)
  const framing = own.lines.filter(({ name }) => name === CSP || name === XFO)
  const [first] = framing
  if (first === undefined) return own
  const fileNames = framing.some(({ file }) => file.fileNames)
  // Least specific first, as the files read them.
  const scopes = [
    { glob: '/**', frame: plan.frame, key: '`security.frame`' },
    ...plan.rules.map((rule) => ({ ...rule, key: `\`routeRules[${JSON.stringify(rule.key)}].frame\`` })).reverse(),
  ].map((scope) => ({ ...scope, addresses: addressesOf(first.file, plan.readableBase, scope.glob) }))
  const all = urlKinds([
    ...scopes.flatMap(({ addresses }) => addresses.flatMap((address) => globParts(wholeGlob(address), fileNames))),
    ...framing.flatMap(({ parts }) => parts),
  ])
  // `null`: too many to compare, which stops the build for a list.
  const kinds = all === null ? null : all.filter(first.file.isAddress)
  const under = scopes.map((scope): Scope => {
    // The last key that is for a page decides there.
    const urls = (kinds ?? []).filter((url) => scopes.findLast((other) => isUnder(other, url)) === scope)
    const isOpen = (url: string): boolean => {
      const now = own.framing(url, true)

      return now === 'bare' || (options.allOrNone === true && own.names.has(CSP) && now === 'ours')
    }

    return { ...scope, urls, open: urls.filter(isOpen) }
  })
  stopForLostList(plan, own, kinds, under)
  warnForLostRules(own, under)

  return own
}

/** `policy` with the frame policy as its last directive. */
const withAncestors = (policy: string, { ancestors }: FrameHeaders): string =>
  [policy.replace(/[;\s]+$/, ''), ancestors === null ? '' : `frame-ancestors ${ancestors}`].filter(Boolean).join('; ')

/** The paths of one frame policy. */
interface Scope {
  glob: string
  addresses: readonly Address[]
  frame: FrameHeaders
  /** Its name in the config. */
  key: string
  /** One URL of every kind where it applies. */
  urls: readonly string[]
  /** Those that may end without `frame-ancestors` because of a policy of the app. */
  open: readonly string[]
}

/** Throw when a list of origins may not reach a page, because the app's own file sets the header it goes in. */
function stopForLostList(plan: SecurityPlan, own: OwnHeaders, kinds: readonly string[] | null, scopes: readonly Scope[]): void {
  const lists = scopes.filter(({ frame }) => frame.xfo === null && frame.ancestors !== null)
  if (lists.length === 0) return
  const policies = own.lines.filter(({ name }) => name === CSP)
  const file = (policies[0] ?? own.lines[0])?.file as OwnHostFile
  if (kinds === null) {
    if (policies.every(hasAncestors)) return stopForFrameOptions(own, lists)
    throw new HostConfigError(
      `[Pyreon] ${file.name} sets a Content-Security-Policy, and ${listed(lists)}, which only \`frame-ancestors\` in that header can do. There are too many ` +
        'rules with `**` or `*` to see whether the list is on every page. Use fewer of them, or say `frame-ancestors` in every policy there.',
    )
  }
  stopForUnclearRules(policies, lists)
  const lost = lists.filter(({ open }) => open.length > 0)
  if (lost.length === 0) return stopForFrameOptions(own, lists)
  const paste: Paste = { plan, own, file, kinds, policies }
  const pages = pathsToPaste(paste, scopes, lost).map((paths) => ({ ...paths, ...pastedRules(paste, paths) }))
  const pasted = [...pages, ...filesTaken(paste, scopes, pages).map((paths) => ({ ...paths, ...fileRules(paste, paths) }))]
  const replaced = pasted.filter(({ isWhole }) => isWhole || file.lastWins === true).flatMap(({ scope }) => scope.urls)
  // A printed policy would come back below a rule that removes it for pages zero cannot tell.
  const removals = policies.filter(
    (line, i) => line.value === null && !isCertain(line) && pasted.some(({ scope }) => scope.open.some((url) => mayMatch(line, url) && policies.slice(0, i).some((above) => above.value !== null && above.on.test(url)))),
  )
  const unclear = [...unclearAt(policies, replaced), ...removals]
  const crossing = [...new Set(pasted.flatMap((it) => it.crossing))]
  const reason =
    unclear.length > 0
      ? `it takes the place of the rule for ${pathsOf(unclear)}, and zero cannot tell which pages that one is for`
      : crossing.length > 0
        ? `the rules for ${crossing.join(', ')} have too many pages in common, and what two of them share needs a rule of its own. Use fewer of them`
        : null
  throw new HostConfigError(
    `[Pyreon] ${file.name} ${own.names.has(CSP) ? 'sets a' : 'removes the'} Content-Security-Policy, which leaves that header to the file, and ${listed(lost)}, which only ` +
      '`frame-ancestors` in that header can do. ' +
      (reason === null
        ? `Add at ${file.paste.at}:\n\n${pasted.flatMap(({ rules }, i) => withoutLater(rules, pasted.slice(Math.max(i + 1, pages.length)))).join(file.paste.between)}\n`
        : `Add a rule for these pages at ${file.paste.at}, with the whole policy they need and this at its end: ${ancestorsOf(lost)}. ` +
          `zero does not print it, because ${reason}.`),
  )
}

const listed = (lists: readonly Scope[]): string => `${lists.map(({ key }) => key).join(' and ')} lists origins`

const ancestorsOf = (lists: readonly Scope[]): string =>
  lists.map(({ key, frame }) => `\`; frame-ancestors ${frame.ancestors}\` for the pages of ${key}`).join(', ')

function pathsOf(lines: readonly OwnLine[]): string {
  // The first form of a name is the one that people read.
  const seen = lines.filter(({ written }, i) => written === undefined || lines.findIndex((line) => line.written === written) === i)

  return seen
    .map(({ path, written, conditional }) => (written !== undefined ? `${written} (write ${path})` : conditional === true ? `${path} (for some requests only)` : path))
    .join(', ')
}

/**
 * The policies that may be the one of a page at `urls` while zero cannot tell
 * on which requests: a rule with a condition, or with an expression in its path.
 */
function unclearAt(policies: readonly OwnLine[], urls: readonly string[]): OwnLine[] {
  return policies.filter((line, i) => {
    if (line.value === null || isCertain(line)) return false
    const isReplaced = (url: string): boolean => line.file.lastWins === true && policies.some((other, k) => k > i && isCertain(other) && other.on.test(url))

    return urls.some((url) => mayMatch(line, url) && !isReplaced(url))
  })
}

/** An own `X-Frame-Options` and a list of ours would contradict each other. */
function stopForFrameOptions(own: OwnHeaders, lists: readonly Scope[]): void {
  const line = own.lines.find(({ name, value }) => name === XFO && value !== null)
  const against = lists.filter(({ urls }) => urls.some((url) => own.framing(url, true) !== 'theirs'))
  if (line === undefined || against.length === 0) return
  throw new HostConfigError(
    `[Pyreon] ${line.file.name} sets X-Frame-Options, which leaves framing to that file, and ${listed(against)}, which ` +
      "X-Frame-Options cannot do. Remove it there and say it in the zero config: `security: { frame: 'same-origin' }` is SAMEORIGIN, `'deny'` is DENY " +
      "(for some paths: `routeRules: { '/docs/**': { frame: … } }`).",
  )
}

/** Stop for a policy without `frame-ancestors` that may take the place of one with a list. */
function stopForUnclearRules(policies: readonly OwnLine[], lists: readonly Scope[]): void {
  const unclear = unclearAt(policies, lists.flatMap(({ open }) => open)).filter((line) => !hasAncestors(line))
  if (unclear.length === 0) return
  throw new HostConfigError(
    `[Pyreon] ${unclear[0]?.file.name} sets a Content-Security-Policy without \`frame-ancestors\` for ${pathsOf(unclear)}, and ${listed(lists)}, ` +
      'which only `frame-ancestors` in that header can do. zero cannot tell which pages the rule is for, so say it there, at the end of its policy: ' +
      `${ancestorsOf(lists)}.`,
  )
}

/** What the rules are printed from. */
interface Paste {
  plan: SecurityPlan
  own: OwnHeaders
  file: OwnHostFile
  kinds: readonly string[]
  /** The policies of the app's files. */
  policies: readonly OwnLine[]
}

/**
 * The paths rules are printed for. `isWhole`: they take back what stands above them, because a printed rule for more paths
 * sets a policy as well, or the file removes one and sets another. So each has every policy of its paths.
 */
interface PastedPaths {
  scope: Scope
  isWhole: boolean
}

/** What the rules have to be for when `lost` do not reach their pages, the widest first. */
function pathsToPaste({ policies }: Paste, scopes: readonly Scope[], lost: readonly Scope[]): PastedPaths[] {
  // A rule inside the paths of a printed line needs a line as well, or the wider one is for its pages too.
  const near = new Set(lost)

  return scopes.flatMap((scope): PastedPaths[] => {
    const around = [...near].filter((other) => scope.open.some((url) => isUnder(other, url)))
    if (around.length === 0) return []
    near.add(scope)
    // Where the file removes a policy and sets another one below, the printed rule for the first would take the second back.
    const setsAgain = policies.some(
      (line, i) => line.value === null && scope.urls.some((url) => line.on.test(url) && policies.slice(i + 1).some((later) => later.value !== null && later.on.test(url))),
    )

    return [{ scope, isWhole: setsAgain || around.some(({ glob }) => glob !== scope.glob) }]
  })
}

interface PastedRule {
  path: string
  text: string
}

interface PastedRules {
  rules: PastedRule[]
  /** The paths of rules that share more pages than are printed one by one. Then `rules` are not all. */
  crossing: string[]
}

/** `rules` without the ones for a path that a `later` one is for. */
const withoutLater = (rules: readonly PastedRule[], later: readonly PastedRules[]): string[] => {
  const paths = new Set(later.flatMap((it) => it.rules.map(({ path }) => path)))

  return rules.filter(({ path }) => !paths.has(path)).map(({ text }) => text)
}

/** The paths of rules for what a path, read as `all`, has in common with the pages at `address`. */
function pathsUnder(file: OwnHostFile, all: readonly Parts[], address: Address): string[] {
  const both = all.map((parts) => commonPaths(parts, wholeGlob(address), file.fileNames))

  return [...both.flatMap(({ globs }) => globs).flatMap(file.paths), ...both.flatMap(({ paths }) => paths).flatMap(file.exact)]
}

/**
 * The rules that give the paths of one `frame` the policies the file has for
 * them, and the frame: each of its rules again, in its order, for the part of
 * its paths that is under the glob.
 */
function pastedRules(paste: Paste, { scope, isWhole }: PastedPaths): PastedRules {
  const { plan, file, kinds, policies } = paste
  const { addresses, frame, open } = scope
  const lines = policies.filter(isCertain)
  const written = new Map<string, PastedRule>()
  const write = (path: string, policy: string, instead: boolean): void => {
    // A later rule for the same path takes the place of the first, at the end.
    written.delete(path)
    if (policy !== '') written.set(path, { path, text: file.rule(path, policy, instead) })
  }
  for (const address of addresses) {
    if (!open.some((url) => isAt(address, url) && !lines.some((line) => line.on.test(url)))) continue
    for (const path of file.paths(wholeGlob(address))) write(path, withAncestors(plan.csp, frame), isWhole)
  }
  for (const line of lines) {
    const its = kinds.filter((url) => line.on.test(url))
    const here = its.filter((url) => isUnder(scope, url))
    // One that loses nothing only where a printed rule would take its place.
    const isReplaced = file.lastWins === true ? written.size > 0 : isWhole
    const isNeeded = (url: string): boolean => isReplaced || (!hasAncestors(line) && open.includes(url))
    if (!here.some(isNeeded)) continue
    const needed = addresses.filter((address) => here.some((url) => isAt(address, url) && isNeeded(url)))
    const paths = here.length === its.length ? [file.read(line.path)] : needed.flatMap((address) => pathsUnder(file, line.parts, address))
    for (const path of paths) write(path, hasAncestors(line) ? (line.value ?? '') : withAncestors(line.value ?? plan.csp, frame), line.value === null)
  }

  return isWhole && file.lastWins !== true ? wholeRules(paste, frame, written.keys()) : { rules: [...written.values()], crossing: [] }
}

/** The files of pages, by name, that a scope decides about while a rule for other pages is for them too. */
interface TakenFiles extends PastedPaths {
  paths: readonly string[]
}

/**
 * A `:name` of `_headers` is for `index.html` too: `/docs/:a/:b` is for the file that `/docs/a` is served from, which has the
 * rule of `/docs/:a`. So the files that a printed rule takes with it need one of their own below, each from the key for its
 * page. Where the last rule alone counts, the paths do not have them.
 */
function filesTaken({ file }: Paste, scopes: readonly Scope[], printed: readonly (PastedPaths & PastedRules)[]): TakenFiles[] {
  if (!file.fileNames || file.lastWins === true) return []
  const globs = scopes.flatMap(({ addresses }) => addresses.flatMap((address) => globParts(wholeGlob(address), true)))
  const taken = new Map<string, readonly { url: string; owner: Scope | undefined }[]>()
  for (const { scope, rules } of printed) {
    for (const { path } of rules) {
      if (!/\/(?::\w+|\*)$/.test(path)) continue
      const { path: name, parts, on } = readPath(file, path.replace(/[^/]+$/, 'index.html'))
      const urls = urlKinds([...parts, ...globs])?.filter((url) => on.test(url) && file.isAddress(url))
      // Too many to look at: a rule of every key then.
      if (urls === undefined) taken.set(name, scopes.map((owner) => ({ url: '', owner })))
      // The last key that is for a page decides there.
      else if (!urls.every((url) => isUnder(scope, url))) {
        taken.set(name, urls.map((url) => ({ url, owner: scopes.findLast((other) => isUnder(other, url)) })))
      }
    }
  }

  return scopes.flatMap((scope) => {
    const its = [...taken].flatMap(([path, all]) => all.filter(({ owner }) => owner === scope).map(({ url }) => ({ path, url })))
    const urls = its.map(({ url }) => url)

    return its.length === 0 ? [] : [{ scope: { ...scope, urls, open: urls }, isWhole: true, paths: [...new Set(its.map(({ path }) => path))] }]
  })
}

function fileRules(paste: Paste, { scope, paths }: TakenFiles): PastedRules {
  const { file, policies } = paste
  const its = paths.flatMap((path) => scope.addresses.flatMap((address) => pathsUnder(file, file.parts(path) ?? [], address)))
  // And for the files among them for which a line of the app's file sets one more policy.
  const shared = its.flatMap((path) => policies.filter(isCertain).flatMap((line) => sharedPaths(file, readPath(file, path), line)))

  return wholeRules(paste, scope.frame, new Set([...its, ...shared.map(({ path }) => path)]))
}

/** Rules that each take back what is above them, so each has every policy of its paths, and the ones for more paths go first. */
function wholeRules(paste: Paste, frame: FrameHeaders, written: Iterable<string>): PastedRules {
  const { plan, own, file, policies } = paste
  const lines = policies.filter(isCertain)
  const { paths, crossing } = withShared(file, written)
  const specificity = ({ parts }: ReadPath): number => specificityOf(globSegments(globOf(parts[0] ?? [])))
  const rules = paths.sort((a, b) => specificity(a) - specificity(b)).map(({ path, on, parts }) => {
    const its = (urlKinds([...parts, ...lines.flatMap((line) => line.parts)]) ?? []).filter((url) => on.test(url))
    const rulesAt = (url: string): number => lines.filter((line) => line.on.test(url)).length
    // Where the fewest rules meet are the ones that are for all of its paths.
    const url = its.sort((a, b) => rulesAt(a) - rulesAt(b))[0] ?? ''
    const policy = own.valuesAt(url, CSP).join(', ')

    return { path, text: file.rule(path, frameAncestorsIn(policy) === null ? withAncestors(policy || plan.csp, frame) : policy, true) }
  })

  return { rules, crossing }
}

/** A path of a host file, read. */
interface ReadPath {
  path: string
  parts: readonly Parts[]
  on: RegExp
}

const readPath = (file: OwnHostFile, path: string): ReadPath => ({ path, parts: file.parts(path) ?? [], on: file.pattern(path) })

/** One URL of every kind that `a` and `b` can tell apart, with whether each is for it. */
const compared = (a: ReadPath, b: ReadPath): { a: boolean; b: boolean }[] =>
  (urlKinds([...a.parts, ...b.parts]) ?? []).map((url) => ({ a: a.on.test(url), b: b.on.test(url) }))

/** Whether every URL of `inner` is one of `outer`. */
const isInside = (inner: ReadPath, outer: ReadPath): boolean => compared(inner, outer).every(({ a, b }) => b || !a)

/** Whether some URLs are for both, and each has some of its own. */
const isCrossing = (a: ReadPath, b: ReadPath): boolean => !isInside(a, b) && !isInside(b, a) && compared(a, b).some((url) => url.a && url.b)

/** At most this many paths are added for what others share. Each pair can add some, and those cross again. */
const MOST_SHARED = 50

/**
 * `from`, and paths for what two of them share that cross, as `/docs/:page` and `/:part/new` do: none of the two is the right
 * one for both. Where that would be too many, `crossing` says which paths they come from.
 */
function withShared(file: OwnHostFile, from: Iterable<string>): { paths: ReadPath[]; crossing: string[] } {
  const given = [...from].map((path) => readPath(file, path))
  const paths = [...given]
  // It grows on the way: a shared one can cross others.
  for (const [i, one] of paths.entries()) {
    for (const other of paths.slice(0, i)) {
      if (!isCrossing(one, other)) continue
      const shared = sharedPaths(file, one, other)
      for (const path of shared) {
        const isPart = shared.some((more) => isInside(path, more) && !isInside(more, path))
        if (!isPart && !paths.some((known) => isInside(path, known) && isInside(known, path))) paths.push(path)
      }
      if (paths.length - given.length <= MOST_SHARED) continue

      return { paths, crossing: given.filter((a) => given.some((b) => isCrossing(a, b))).map(({ path }) => path) }
    }
  }

  return { paths, crossing: [] }
}

/** The paths of rules for what two paths share. */
function sharedPaths(file: OwnHostFile, one: ReadPath, other: ReadPath): ReadPath[] {
  const both = one.parts.flatMap((a) => other.parts.map((b) => commonPaths(a, globOf(b), file.fileNames)))
  const all = both.flatMap(({ globs, paths }) => [...globs.flatMap((glob) => globParts(glob, file.fileNames)), ...paths]).flatMap(file.exact)

  // Some are for a little more.
  return all.map((path) => readPath(file, path)).filter((path) => file.isAddress(path.path) && isInside(path, one) && isInside(path, other))
}

/** Say which headers the app's files set for some paths only, on a host where the other paths cannot get ours. */
function warnForSomePaths(own: OwnHeaders): void {
  for (const name of own.names) {
    if (own.everywhere.has(name)) continue
    const lines = own.lines.filter((line) => line.name === name && line.value !== null)
    const paths = `${lines[0]?.file.name} sets ${name} for ${pathsOf(lines)} only`
    // oxlint-disable-next-line no-console
    console.warn(
      name === XFO
        ? `[Pyreon] ${paths}. This build is one page for every path, and zero sends its own for all of them, so the two meet there. ` +
            'Remove it and use `security.frame`.'
        : `[Pyreon] ${paths}. This build is one page for every path, and zero leaves the header to your file, so your other paths go out ` +
            'without it. Set it for every path there, or remove it and use `zero({ security })`.',
    )
  }
}

/** Say which `routeRules` frames the app's files overrule. */
function warnForLostRules(own: OwnHeaders, scopes: readonly Scope[]): void {
  for (const { key, frame, urls } of scopes.slice(1).reverse()) {
    const overruled = urls.some((url) => {
      // The most specific rule of a file is its last one.
      if (own.framing(url) === 'theirs') return frameAncestorsIn(own.valuesAt(url, CSP).at(-1) ?? null) !== frame.ancestors
      const xfo = own.valuesAt(url, XFO).at(-1)

      return xfo !== undefined && xfo.toUpperCase() !== frame.xfo
    })
    if (!overruled) continue
    const file = own.lines.find(({ name }) => name === CSP || name === XFO)?.file.name
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] ${file} has framing headers of its own, so ${key} does not decide who may frame ` +
        'the static files there. Remove one of the two.',
    )
  }
}
