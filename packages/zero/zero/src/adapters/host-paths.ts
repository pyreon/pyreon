/**
 * `routeRules` globs in the path languages of the hosts, and those languages
 * read back: `_headers` and `netlify.toml` (`*`, `:name`), `vercel.json`
 * (`path-to-regexp`) and Vercel's `routes` (regular expressions).
 */
import { _readPath } from '@pyreon/router/internal'
import { escapeRegExp, globSegments } from '../route-globs'
import { requestedPath } from './static-files'

// ─── Written ────────────────────────────────────────────────────────────────

/** What `_readPath` keeps encoded, except for a `/`, as a person writes it. */
export const writtenName = (name: string): string => name.replaceAll('%25', '%')

/** `name` (from `_readPath`) as browsers send it in a path, and with every sign encoded: `@a` and `%40a`. */
const encodedNames = (name: string): string[] =>
  // Both encode the `%` that `name` has for a sign it keeps encoded.
  [requestedPath(`/${name}`).slice(1), encodeURIComponent(name)].map((form) => form.replaceAll('%25', '%'))

/** `path` of `_headers` with `write` for each name in it. */
const withNames = (path: string, write: (name: string) => string): string =>
  path
    .split('/')
    .map((part) => (part === '' || part === '*' || part.startsWith(':') ? part : write(_readPath(part))))
    .join('/')

/** Writes a path in one form. */
type WritePath = (path: string) => string

/**
 * The two forms in which Cloudflare has the names of a path: as a browser sends it, and, for the file of a page, with every
 * sign encoded: `/@a` is at `/%40a`. A `:` inside a name would be the start of a placeholder.
 */
export const CLOUDFLARE_FORMS: readonly WritePath[] = [0, 1].map(
  (form) => (path) => withNames(path, (name) => (encodedNames(name)[form] as string).replaceAll(':', '%3A')),
)

/** A path of {@link splatPaths} in each form that Cloudflare compares with a rule. */
export const cloudflareForms = (path: string): string[] => [...new Set(CLOUDFLARE_FORMS.map((write) => write(path)))]

/** The path of a rule as Cloudflare reads it: as a URL. A name in it is one of the two forms then, or no address of a file. */
export const cloudflareRulePath = (path: string): string => (path.startsWith('/') ? new URL(`http://host${path}`).pathname : path)

/** A path as it is written and as a browser sends it, for a host that does not say which one it compares. */
export const WRITTEN_FORMS: readonly WritePath[] = [
  (path) => withNames(path, writtenName),
  (path) => withNames(path, (name) => encodedNames(name)[0] as string),
]

/** Whether every name of `path` is in the same one of the {@link WRITTEN_FORMS}, as in each address of a page. */
export const isInOneForm: (path: string) => boolean = (path) => WRITTEN_FORMS.some((write) => write(path) === path)

/** `text` for a regular expression, also for one in a `source` of `vercel.json`, where a `:` starts a parameter. */
const literal = (text: string): string => escapeRegExp(text).replaceAll(':', '\\:')

/** A name as part of a regular expression: each form a host may have it in. One rule is for all, so nothing is sent twice. */
function nameSource(name: string): string {
  const forms = [...new Set([writtenName(name), ...encodedNames(name)])].map(literal)

  return forms.length === 1 ? (forms[0] as string) : `(?:${forms.join('|')})`
}

/**
 * A glob as `_headers` paths: `*` is a `:placeholder` (one segment), `**` is
 * any text, and nothing at all, which is a path of its own. The names are as a
 * person reads them, or in one of the forms of {@link CLOUDFLARE_FORMS} and {@link WRITTEN_FORMS}.
 */
export function splatPaths(base: string, glob: string): string[] {
  const path = (parts: readonly string[]): string =>
    `${base}${parts.map((s, i) => `/${s === '**' ? '*' : s === '*' ? `:s${i}` : s}`).join('')}`
  const out = new Set<string>()
  // Each `**` is there or not.
  const all = globSegments(glob).reduce<string[][]>((forms, s) => forms.flatMap((form) => (s === '**' ? [[...form, s], form] : [[...form, s]])), [[]])
  for (const parts of all) {
    const written = path(parts)
    if (written !== '') out.add(written)
    if (!written.endsWith('*')) out.add(`${written}/`)
  }

  return [...out]
}

/** `*` in a regular expression: any name, but not the one of the file that the page above is served from. */
const ANY_NAME = String.raw`(?!index\.html$)[^/]+`

/**
 * A glob as a regular expression for the text after a path's first `/`: the
 * language of `matchesServedPath`. Written as `/(…)` it is a valid `source` of
 * `vercel.json`, which takes an expression in parentheses only.
 */
export function globTail(base: string, glob: string): string {
  const segments = [...globSegments(_readPath(base)), ...globSegments(glob)]
  if (segments.length === 0) return '(?:index\\.html)?'
  const named = segments.findIndex((segment) => segment !== '**')
  if (named === -1) return '.*'
  const rest = segments
    .slice(named)
    .map((segment) => (segment === '**' ? '(?:/[^/]+)*' : segment === '*' ? `/${ANY_NAME}` : `/${nameSource(segment)}`))
    .join('')

  return `${named === 0 ? '' : '(?:[^/]+/)*'}${rest.slice(1)}(?:/(?:index\\.html)?|\\.html)?`
}

// ─── Read back ──────────────────────────────────────────────────────────────

const NEVER = /(?!)/

/** A path of `vercel.json` with its names as in the globs. A sign that was encoded is no part of an expression. */
const decodedSource = (source: string): string =>
  source.replace(/(?:%[\da-f]{2})+|%/gi, (encoded) => literal(_readPath(encoded)))

/** A path of `_headers` or `netlify.toml`, for addresses in the form it is written in. */
export function splatPattern(path: string): RegExp {
  const parts = path.split(/(\*|:\w+)/)

  return new RegExp(`^${parts.map((part, i) => (i % 2 === 0 ? escapeRegExp(part) : part === '*' ? '.*' : '[^/]+')).join('')}$`)
}

/** The index of the `)` that closes the `(` at `open`, or -1. */
function closing(source: string, open: number): number {
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '\\') i++
    else if (source[i] === '(') depth++
    else if (source[i] === ')' && --depth === 0) return i
  }

  return -1
}

/**
 * A `source` of `vercel.json`, or a `src` of its `routes`, which starts with
 * `^`. One this cannot read matches nothing.
 */
export function vercelPattern(written: string): RegExp {
  const source = decodedSource(written)
  let out = ''
  for (let i = 0; i < source.length && !source.startsWith('^'); ) {
    const slash = source[i] === '/' ? '/' : ''
    let end = i + slash.length
    const name = /^:\w+/.exec(source.slice(end))?.[0]
    end += name?.length ?? 0
    let inner = name === undefined ? '' : '[^/]+'
    if (source[end] === '(') {
      const close = closing(source, end)
      if (close === -1) return NEVER
      inner = source.slice(end + 1, close)
      end = close + 1
    }
    if (inner === '') {
      if (source[i] === '\\') i++
      out += escapeRegExp(source[i] ?? '')
      i++
      continue
    }
    const repeat = /^[*+?]/.exec(source.slice(end))?.[0] ?? ''
    out += `(?:${slash}(?:${inner}))${repeat}`
    i = end + repeat.length
  }
  try {
    return new RegExp(source.startsWith('^') ? source : `^${out}$`)
  } catch {
    return NEVER
  }
}

// ─── As parts ───────────────────────────────────────────────────────────────

/**
 * A path, segment by segment: names, and the three below. A `/` at its end is
 * an empty name.
 */
export type Parts = readonly string[]

/** One name, whichever. No name has a `/` in it. */
export const ONE = '/one'
/** Any number of names, none too. */
export const NAMES = '/names'
/** Any text: one name or more, or only the `/` before it. */
const REST = '/rest'

/** Whether a part is no name but one of the three above. */
export const isWildcard = (part: string): boolean => part.startsWith('/')

/** `path` split at each `/`, each part read by `read`; `null` when one cannot be. */
function readParts(path: string, read: (part: string) => string | null): Parts | null {
  if (!path.startsWith('/')) return null
  const parts = path.split('/').slice(1).map(read)

  return parts.includes(null) ? null : (parts as string[])
}

/** A path of `_headers` or `netlify.toml`; `null` for one with a wildcard inside a name. */
export const splatParts = (path: string): Parts | null =>
  readParts(path, (part) => (part === '*' ? REST : /^:\w+$/.test(part) ? ONE : /[*:]/.test(part) ? null : part))

/** The forms of one name ({@link nameSource}), decoded. */
const SAME_NAMES = String.raw`\((?:\?:)?((?:[^.*+?^{}$()|[\]\\]|\\.)+)(?:\|\1)+\)`

/** The glob {@link globTail} wrote `tail` for, which is decoded. */
function globOfTail(tail: string): string | null {
  const glob = `/${tail === '.*' ? '**' : tail.replace(/\(\?:(?:index\\\.html\)|\/\(\?:index\\\.html\)\?\|\\\.html\))\?$/, '')}`
    .replace(/^\/\(\?:\[\^\/\]\+\/\)\*/, '/**/')
    .replaceAll('(?:/[^/]+)*', '/**')
    .replaceAll(ANY_NAME, '*')
    .replace(new RegExp(SAME_NAMES, 'g'), '$1')
    .replace(/\\(.)/g, '$1')

  return decodedSource(globTail('', glob)) === tail ? glob : null
}

/** One part of a `source` of `vercel.json`. */
function readSourcePart(part: string): string | null {
  if (/^(?::\w+)?\(\.\*\)$/.test(part)) return REST
  if (/^:\w+$/.test(part)) return ONE
  if (/^:\w+\*$/.test(part)) return NAMES
  const name = new RegExp(`^${SAME_NAMES}$`).exec(part)?.[1] ?? (/^(?:[^(){}:*+?\\]|\\.)*$/.test(part) ? part : null)

  return name?.replace(/\\(.)/g, '$1') ?? null
}

/** A `source` of `vercel.json` or a `src` of its `routes`; `null` for one with an expression of its own. */
export function vercelParts(written: string): readonly Parts[] | null {
  const source = decodedSource(written).replaceAll(`(${ANY_NAME})`, '')
  const src = /^\^(\/.*)\$$/.exec(source)?.[1]
  const parts =
    src === undefined
      ? readParts(source, readSourcePart)
      : readParts(src, (part) => (/^(?:\.\*|\(\.\*\))$/.test(part) ? REST : /^[\w%~-]*$/.test(part) ? part : null))
  if (parts !== null) return [parts]
  const glob = globOfTail(/^\/\((.*)\)$/.exec(source)?.[1] ?? '(')

  return glob === null ? null : globParts(glob, true)
}

/**
 * The URLs of the pages of a glob, one entry for each form: with and without a
 * `/` at the end and, where the host serves a page by the name of its `file`
 * too, as `/a/index.html` and `/a.html`.
 */
export function globParts(glob: string, file: boolean): readonly Parts[] {
  const parts = globSegments(glob).map((segment) => (segment === '**' ? NAMES : segment === '*' ? ONE : segment))
  const named = [...parts]
  while (named.at(-1) === NAMES) named.pop()
  const page = named.pop()
  const pages = file ? [[...parts, 'index.html'], ...(page === undefined || page === ONE ? [] : [[...named, `${page}.html`]])] : []

  return [parts, [...parts, ''], ...pages]
}

/** `parts` as a glob. */
export const globOf = (parts: Parts): string => `/${parts.map((part) => (part === ONE ? '*' : part.startsWith('/') ? '**' : part)).join('/')}`

/** Whether `parts` are for every URL. */
export const isEverything = (parts: Parts): boolean => parts.length === 1 && parts[0] === REST

/** Whether a `source` has `:name`, `(…)` or both at `at`, and `?` or `*` behind it. */
function hasOptionalGroup(source: string, at: number): boolean {
  const name = /^:\w+/.exec(source.slice(at))?.[0] ?? ''
  const open = at + name.length
  const end = source[open] === '(' ? closing(source, open) + 1 : open

  return end > at && /^[?*]/.test(source.slice(end))
}

/**
 * Of a path that cannot be read, the text all its URLs start with, and URLs
 * under it as parts: together they stand for more than the path is for. `read`
 * is for the names in it.
 */
export function startOf(path: string, read: (name: string) => string): { start: string; parts: readonly Parts[] } {
  const isRegExp = path.startsWith('^')
  const [, text = '', next = ''] = (isRegExp ? /^\^([^(:*^$.\\{?+[|]*)(.?)/ : /^([^(:*.\\{?+]*)(.?)/).exec(path) ?? []
  // What `?`, `{0,1}` and, in a regular expression, `*` stand behind may be missing. In a
  // `source` the `/` in front of a group is missing with it: `/a/:b?` is for `/a` too.
  const isOptional = next === '?' || next === '{' || (isRegExp ? next === '*' : text.endsWith('/') && hasOptionalGroup(path, text.length))
  const start = read(isRegExp && path.includes('|') ? '' : isOptional ? text.slice(0, -1) : text)
  const names = start.split('/').slice(1)
  const last = names.pop() ?? ''
  const cut = `${last}${ANY_SEGMENT}`

  return { start, parts: [[...names, last], [...names, last, REST], [...names, cut], [...names, cut, REST]] }
}

/** A name no app uses, for a segment that can have any. */
export const ANY_SEGMENT = 'zero-any-page'

/** The places in `parts` a reader is at when it stands before the one at `at`. */
const before = (parts: Parts, at: number): number[] => (parts[at] === NAMES ? [at, ...before(parts, at + 1)] : [at])

/** The places after `name` was read at `at`. */
function after(parts: Parts, at: number, name: string): number[] {
  const part = parts[at]
  if (part === REST) return [at, ...before(parts, at + 1)]
  if (part === name || (part === ONE && name !== '')) return before(parts, at + 1)

  return part === NAMES && name !== '' ? before(parts, at) : []
}

/**
 * One URL of every kind `patterns` can tell apart, at any depth: whatever
 * comes behind two URLs of one kind, the same patterns match both. So what
 * each of these URLs shows is true of every URL there is. `null` when there are
 * more than `limit`.
 */
export function urlKinds(patterns: readonly Parts[], limit = 4000): string[] | null {
  const urls: string[] = []
  const seen = new Set<string>()
  const open = [{ url: '', at: patterns.map((parts) => before(parts, 0)) }]
  for (const { url, at } of open) {
    // Any name but these does what `ANY_SEGMENT` does here.
    const names = at.flatMap((places, i) => places.map((place) => patterns[i]?.[place] ?? '')).filter((part) => !part.startsWith('/'))
    for (const name of new Set([ANY_SEGMENT, ...names, ''])) {
      const next = at.map((places, i) => [...new Set(places.flatMap((place) => after(patterns[i] as Parts, place, name)))].sort((a, b) => a - b))
      const kind = `${name === ''}${JSON.stringify(next)}`
      if (seen.has(kind)) continue
      if (urls.length === limit) return null
      seen.add(kind)
      urls.push(`${url}/${name}`)
      if (name !== '') open.push({ url: `${url}/${name}`, at: next })
    }
  }

  return urls
}

/**
 * The paths both `a` and `b`, which have no `REST`, are for. With `allows`: only where it says yes to what the two have in
 * each place of the path.
 */
export function common(a: Parts, b: Parts, allows: (x: string, y: string) => boolean = () => true): Parts[] {
  const [x, ...restOfA] = a
  const [y, ...restOfB] = b
  if (y === NAMES && x !== NAMES) return common(b, a, (its, theirs) => allows(theirs, its))
  if (x === NAMES) {
    const isTaken = y !== undefined && y !== '' && allows(x, y)
    const one = isTaken ? common(a, restOfB, allows).map((parts) => [y, ...parts]) : []

    return [...common(restOfA, b, allows).map((parts) => (y === NAMES ? [NAMES, ...parts] : parts)), ...one]
  }
  if (x === undefined || y === undefined) return x === y ? [[]] : []
  const name = x === y || (y === ONE && x !== '') ? x : x === ONE && y !== '' ? y : null

  return name === null || !allows(x, y) ? [] : common(restOfA, restOfB, allows).map((parts) => [name, ...parts])
}

const listOf = (parts: Parts): string => parts.join('\n')

/** The paths a rule for `parts` has in common with the pages of `glob`: whole `globs` where it is for every form of their pages, else single `paths`. */
export function commonPaths(parts: Parts, glob: string, file: boolean): { globs: string[]; paths: Parts[] } {
  const names = parts.flatMap((part) => (part === REST ? [ONE, NAMES] : [part]))
  const forms = parts.at(-1) === REST ? [names, [...names, ''], [...parts.slice(0, -1), '']] : [names]
  const found = new Map<string, Parts>()
  // The name of the file is no name of a page: only the form that ends with it has it.
  const isOther = (both: Parts, form: Parts): boolean => file && both.at(-1) === 'index.html' && form.at(-1) !== 'index.html'
  for (const a of forms) for (const b of globParts(glob, file)) for (const both of common(a, b)) if (both.length > 0 && !isOther(both, b)) found.set(listOf(both), both)
  const globs: string[] = []
  for (const both of [...found.values()]) {
    const pages = globParts(globOf(both), file)
    if (both.at(-1) === '' || !pages.every((page) => found.has(listOf(page)))) continue
    globs.push(globOf(both))
    for (const page of pages) found.delete(listOf(page))
  }

  return { globs, paths: [...found.values()] }
}

/** `parts` as paths of `_headers`, where a `*` is any text and `/a/*` has `/a/` with it. */
export function splatsOf(parts: Parts): string[] {
  let paths = ['']
  for (const [i, part] of parts.entries()) {
    if (part === NAMES) paths = parts[i - 1] === ONE ? paths.map((path) => path.replace(/:s\d+$/, '*')) : paths.flatMap((path) => [`${path}/*`, path])
    else paths = paths.map((path) => `${path}/${part === ONE ? `:s${i}` : part}`)
  }

  return paths.filter((path) => path !== '')
}

/** A name in a `source` of `vercel.json`, in each form a host may have it in. */
function nameOfSource(name: string): string {
  const source = nameSource(name)

  return source.startsWith('(?:') ? `(${source.slice(3)}` : name.replace(/[(){}:*+?\\]/g, '\\$&')
}

/** `parts` as a `source` of `vercel.json`. */
export const sourceOfParts = (parts: Parts): string =>
  `/${parts.map((part, i) => (part === ONE ? `:s${i}(${ANY_NAME})` : part === NAMES ? `:s${i}*` : nameOfSource(part))).join('/')}`
