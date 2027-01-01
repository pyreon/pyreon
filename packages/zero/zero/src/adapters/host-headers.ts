/**
 * The security headers of what a host serves WITHOUT the server: prerendered
 * pages, `public/` files, hashed assets. The server's own answers get theirs
 * from the request pipeline; a CDN needs them in its own config file:
 *
 * - Cloudflare Pages: `_headers`. Every matching rule applies in file order
 *   and `! Name` removes what an earlier rule set, so a `routeRules` frame is a
 *   block that removes the default and sets its own.
 * - Netlify and any other host that reads `_headers`: what happens when two
 *   rules set one header is not documented, so no URL ever matches two of our
 *   blocks that set the same name. With `routeRules` frames, the framing
 *   headers are written per file. A URL with signs that browsers encode has two
 *   blocks, one for each of its forms: see `isHarmedTwice`.
 * - Vercel: `routes` of the Build Output API, one matching route per path.
 *
 * HSTS is in none of them: these files cannot tell an https request from an
 * http one.
 *
 * The app's own host file wins, path by path (`own-host-files.ts`): where it
 * sets a header, that is the only one; everywhere else it is ours.
 */
import { globSegments, matchesRouteGlob, matchesServedPath, readablePath } from '../route-globs'
import type { FrameHeaders, SecurityPlan } from '../security-headers'
import { frameAncestorsIn, frameOf, missingHeaders, resolveSecurity } from '../security-headers'
import type { ZeroConfig } from '../types'
import { HostConfigError } from './host-config-error'
import { cloudflareForms, globTail, splatPaths, writtenName } from './host-paths'
import type { OwnHeaders } from './own-host-files'
import { declaredInVercelJson, FRAMING, headersFile, netlifyTomlFile, NO_OWN_HEADERS, readOwnHeaders, vercelJsonFile } from './own-host-files'
import { alternatives, listStaticFiles, pathForms } from './static-files'

type HeaderList = readonly (readonly [name: string, value: string])[]

const XFO = 'X-Frame-Options'
const CSP = 'Content-Security-Policy'

/**
 * Our headers for the paths under `frame`, for a host that puts the app's own
 * rules after ours. `theirs`: the headers left to the app's file altogether.
 *
 * A path with an own policy keeps our `X-Frame-Options`; browsers ignore it
 * where that policy has `frame-ancestors`.
 */
function fileHeaders(plan: SecurityPlan, frame: FrameHeaders, own: OwnHeaders, theirs: ReadonlySet<string> = own.everywhere): HeaderList {
  const answer = new Headers()
  for (const name of theirs) answer.set(name, '')
  // A list their policy does not have has stopped the build.
  if (answer.has(CSP) && (own.framed || frame.xfo === null)) answer.set(CSP, 'frame-ancestors')

  return missingHeaders(plan, frame, answer)
}

/**
 * `frame` for a host where nothing can take a header of ours back for a path:
 * an own `X-Frame-Options` would lose against a `frame-ancestors` of ours, so
 * with one in the app's file ours is `X-Frame-Options` alone.
 */
const besideOwn = (own: OwnHeaders, frame: FrameHeaders): FrameHeaders =>
  own.names.has(XFO.toLowerCase()) && frame.xfo !== null ? { ...frame, ancestors: null } : frame

/** `policy` without its `frame-ancestors`. */
const withoutAncestors = (policy: string): string =>
  policy.split(';').filter((directive) => directive.trim() !== '' && frameAncestorsIn(directive) === null).join(';').trim()

/**
 * The frames of the lines that a stopped build can print for `path`: of the keys for this page, or for its file by name. The
 * one of `security` is printed when it is a list, and for the files that a line for other pages takes with it (`filesTaken`).
 */
const framesFor = (plan: SecurityPlan, path: string): FrameHeaders[] => [
  ...(plan.frame.xfo === null || path.endsWith('/index.html') ? [plan.frame] : []),
  ...plan.rules.filter(({ glob }) => matchesServedPath(glob, readablePath(path)) || matchesRouteGlob(glob, readablePath(path))).map(({ frame }) => frame),
]

/**
 * The policies that a file has for one form of an address, as one value for the other form. A browser takes only what every
 * policy of a value allows, so one `frame-ancestors` stays. This one, the first that there is:
 *
 * 1. The last list that the app wrote.
 * 2. None, when the page is for everybody (`frame: false`) and the last value has none.
 * 3. The last list that a stopped build printed.
 *
 * A printed line repeats a policy that stands above it, with a list of `frames`. A line of the app that does the same counts
 * as printed, also with the `'none'` of `security` at `…/index.html`: nothing tells the two apart.
 */
function policyOfForm(values: readonly string[], frame: FrameHeaders, frames: readonly FrameHeaders[]): string {
  const policies = values.flatMap((value) => value.split(',')).map((policy) => {
    const list = frameAncestorsIn(policy)

    return { policy: policy.trim(), list, bare: withoutAncestors(policy) }
  })
  const lists = policies.filter(({ list }) => list !== null)
  const isPrinted = (one: (typeof policies)[number]): boolean =>
    frames.some(({ ancestors }) => ancestors === one.list) &&
    policies.slice(0, policies.indexOf(one)).some(({ list, bare }) => list === null && bare === one.bare)
  const isForAll = frame.xfo === null && frame.ancestors === null && frameAncestorsIn(values.at(-1) ?? null) === null
  const stays = lists.findLast((one) => !isPrinted(one)) ?? (isForAll ? undefined : lists.at(-1))

  return [...new Set(policies.map((one) => (one === stays ? one.policy : one.bare)))].filter(Boolean).join(', ')
}

/**
 * Our headers for the page at `url`: what the server would add to an answer with the headers of the app's file. A header that
 * the file has for another of the `forms` of the page only has the same value here, so the blocks of a page agree.
 */
function headersAt(plan: SecurityPlan, { path, frame, forms }: FileUrl, own: OwnHeaders, url: string): HeaderList {
  const answer = new Headers()
  const same: [string, string][] = []
  for (const name of own.names) {
    const here = own.valuesAt(url, name)
    const values = here.length > 0 ? here : forms.map((form) => own.valuesAt(form, name)).find((other) => other.length > 0)
    if (values === undefined) continue
    const value = here.length === 0 && name === CSP.toLowerCase() ? policyOfForm(values, frame, framesFor(plan, path)) : values.join(', ')
    answer.set(name, value)
    if (here.length === 0 && !isHarmedTwice(name)) same.push([name, value])
  }

  return [...same, ...missingHeaders(plan, frame, answer)]
}

const isFraming = ([name]: readonly [string, string]): boolean => (FRAMING as readonly string[]).includes(name)

// ─── `_headers` ─────────────────────────────────────────────────────────────

function block(path: string, lines: readonly string[]): string {
  return lines.length === 0 ? '' : `${path}\n${lines.map((line) => `  ${line}\n`).join('')}`
}

const headerLines = (headers: HeaderList): string[] => headers.map(([name, value]) => `${name}: ${value}`)

/** {@link splatPaths} for Cloudflare Pages, where a rule takes one `*`. */
export function cloudflarePaths(base: string, glob: string): string[] {
  if (globSegments(glob).filter((segment) => segment === '**').length > 1) {
    throw new HostConfigError(
      `[Pyreon] routeRules[${JSON.stringify(glob)}].frame cannot be written for Cloudflare Pages: a rule there takes one \`**\`. Split it into several globs.`,
    )
  }

  return splatPaths(base, glob).flatMap(cloudflareForms)
}

/** The `_headers` rules for Cloudflare Pages. */
export function cloudflareHeaders(plan: SecurityPlan, own: OwnHeaders): string {
  // A rule takes back the framing of `/*` and sets its own.
  const takenBack = FRAMING.filter((name) => !own.everywhere.has(name.toLowerCase())).map((name) => `! ${name}`)
  // Where the app's file sets a header, ours goes: Cloudflare would send both.
  const replaced = own.lines.filter(({ name, value }) => value !== null && !own.everywhere.has(name))
  const isXfo = ({ name }: { name: string }): boolean => name === XFO.toLowerCase()
  // An own `X-Frame-Options` would lose against a `frame-ancestors` of ours.
  const unframed = headerLines(fileHeaders(plan, { xfo: null, ancestors: null }, own).filter(([name]) => name === CSP))
  const policyBack = own.everywhere.has(CSP.toLowerCase()) ? [] : [`! ${CSP}`, ...unframed]

  return [
    block('/*', headerLines(fileHeaders(plan, plan.frame, own))),
    // Least specific first: the last matching rule decides.
    ...[...plan.rules].reverse().flatMap((rule) => {
      const lines = [...takenBack, ...headerLines(fileHeaders(plan, rule.frame, own).filter(isFraming))]

      return cloudflarePaths(plan.base, rule.glob).map((path) => block(path, lines))
    }),
    ...replaced.filter(isXfo).map(({ path, name }) => block(path, [`! ${name}`, ...policyBack])),
    ...replaced.filter((line) => !isXfo(line)).map(({ path, name }) => block(path, [`! ${name}`])),
  ].join('')
}

/** The URLs a host serves a file at (`/a/index.html` → `/a`, `/a/`). */
function urlsOf(file: string): string[] {
  if (file.endsWith('/index.html')) {
    const dir = file.slice(0, -'/index.html'.length)

    return [...(dir === '' ? [] : [dir]), `${dir}/`, file]
  }

  return file.endsWith('.html') ? [file.slice(0, -'.html'.length), file] : [file]
}

/** The URL of a static file, as it is written and as it is requested, where these differ. */
interface FileUrl {
  /** Without the base. */
  path: string
  forms: readonly string[]
  frame: FrameHeaders
}

/** Every URL of the static `files` (as `listStaticFiles` lists them), with its frame. */
const fileUrls = (plan: SecurityPlan, files: readonly string[]): FileUrl[] =>
  [...new Set(files.flatMap(urlsOf))].map((path) => ({ path, forms: pathForms(`${writtenName(plan.readableBase)}${path}`), frame: frameOf(plan, path) }))

/**
 * Whether a header says nothing any more when a host sends the same value twice, which makes a list of it. Browsers read
 * two equal values of all our others like one: `X-Frame-Options`, the two of the CSP, `X-Content-Type-Options`,
 * `Referrer-Policy` and `Permissions-Policy`.
 */
const isHarmedTwice = (name: string): boolean => /^cross-origin-/i.test(name)

/**
 * The `_headers` rules for a host whose rule for overlapping paths is unknown.
 * A header is written for `/*` when every file gets the same and the app has no
 * rule for it, and for each URL otherwise; a URL that is no file (the host's
 * 404 page) then has none. Without `files` there is one page for every path.
 */
export function portableHeaders(plan: SecurityPlan, own: OwnHeaders, files: readonly string[]): string {
  if (files.length === 0) {
    const theirs = [...own.names].filter((name) => name !== XFO.toLowerCase() || own.everywhere.has(name))

    return block('/*', headerLines(fileHeaders(plan, besideOwn(own, plan.frame), own, new Set(theirs))))
  }
  const urls = fileUrls(plan, files).flatMap((file) =>
    file.forms.map((url, i) => ({ url, isLast: i === file.forms.length - 1, headers: headersAt(plan, file, own, url) })),
  )
  const shared = (urls[0]?.headers ?? []).filter(
    ([name, value]) => !own.names.has(name.toLowerCase()) && urls.every(({ headers }) => headers.some((h) => h[0] === name && h[1] === value)),
  )

  return [
    block('/*', headerLines(shared)),
    ...urls.map(({ url, isLast, headers }) =>
      block(url, headerLines(headers.filter(([name]) => (isLast || !isHarmedTwice(name)) && !shared.some((h) => h[0] === name)))),
    ),
  ].join('')
}

const SECTION_START = '# zero({ security }): generated by the build\n'
const SECTION_END = '# end of zero({ security })\n'

/** `text` without the section an earlier build wrote and the empty line after it (an output directory Vite did not empty). */
function withoutSection(text: string): string {
  const start = text.indexOf(SECTION_START)
  const end = text.indexOf(SECTION_END)

  return start === -1 || end < start ? text : text.slice(0, start) + text.slice(end + SECTION_END.length).replace(/^\n/, '')
}

async function readText(path: string): Promise<string> {
  const { readFile } = await import('node:fs/promises')

  return readFile(path, 'utf-8').catch(() => '')
}

export interface HeadersFileOptions {
  /** The directory the host serves. */
  dir: string
  config: ZeroConfig
  assetsDir?: string | undefined
  dialect: 'cloudflare' | 'portable'
  /** Vite's root, where a `netlify.toml` that also sets headers may be. */
  projectRoot?: string
  /** Every URL is answered with `index.html`, so the paths a rule matches are no files. */
  singlePage?: boolean
}

/**
 * Write the security headers into `<dir>/_headers`, in front of what is there
 * (the app's own rules, early hints, the asset cache rule), so on Cloudflare
 * the app's `! Name` still removes one of ours.
 */
export async function writeSecurityHeadersFile(options: HeadersFileOptions): Promise<void> {
  const plan = resolveSecurity(options.config)
  const { writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const file = join(options.dir, '_headers')
  const before = await readText(file)
  const existing = withoutSection(before)
  const rules = plan === null ? '' : await headersFileRules(plan, options, existing)
  const text = rules === '' ? existing : `${SECTION_START}${rules}${SECTION_END}${existing === '' ? '' : `\n${existing}`}`
  if (text !== before) await writeFile(file, text)
}

/** Our rules for a `_headers` file in which the app has `existing`. */
async function headersFileRules(plan: SecurityPlan, options: HeadersFileOptions, existing: string): Promise<string> {
  const { join } = await import('node:path')
  const toml = options.projectRoot === undefined ? '' : await readText(join(options.projectRoot, 'netlify.toml'))
  const portable = options.dialect === 'portable'
  // Before anything about the app's file: the lines for such a key cannot be written there either.
  if (!portable) for (const { glob } of plan.rules) cloudflarePaths(plan.base, glob)
  const files = portable && options.singlePage !== true ? await listStaticFiles(options.dir, { assetsDir: options.assetsDir, html: true }) : []
  const own = readOwnHeaders(plan, [headersFile(existing, options.dialect), netlifyTomlFile(toml)], {
    allOrNone: portable && files.length === 0,
  })
  if (options.singlePage === true && portable && plan.rules.length > 0) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] routeRules[${JSON.stringify(plan.rules[0]?.key)}].frame does not reach this mode: 'spa' build: its host's ` +
        '`_headers` cannot give one path of a single page other headers. Every path gets `security.frame`; set that, or ' +
        'configure the path at your host.',
    )
  }

  return portable ? portableHeaders(plan, own, files) : cloudflareHeaders(plan, own)
}

// ─── Vercel ─────────────────────────────────────────────────────────────────

/** The paths that match `src`, for which `url` stands: a file, or a page that answers `methods` from one. */
export interface VercelServedFile {
  url: string
  src: string
  methods?: readonly string[]
}

export type VercelHeaderRoute = {
  src: string
  methods?: readonly string[]
  headers: Record<string, string>
  continue: true
}

/**
 * The header routes for `.vercel/output/config.json`, to go first in `routes`.
 * Each path matches one of them. `only`: patterns of the paths served as files,
 * when a function serves the rest (it sets its own headers); without it, every
 * path, as `^/(…)$`.
 */
export function vercelHeaderRoutes(plan: SecurityPlan, own: OwnHeaders, only?: readonly VercelServedFile[]): VercelHeaderRoute[] {
  const route = (src: string, pairs: HeaderList): VercelHeaderRoute[] =>
    pairs.length === 0 ? [] : [{ src, headers: Object.fromEntries(pairs), continue: true }]
  if (only !== undefined) {
    const groups = new Map<string, { headers: HeaderList; methods: Pick<VercelServedFile, 'methods'>; srcs: string[] }>()
    for (const { url, src, ...methods } of only) {
      const headers = fileHeaders(plan, besideOwn(own, frameOf(plan, url)), own)
      const key = JSON.stringify([headers, methods])
      const group = groups.get(key) ?? { headers, methods, srcs: [] }
      group.srcs.push(src)
      groups.set(key, group)
    }

    return [...groups.values()].flatMap(({ headers, methods, srcs }) =>
      alternatives(srcs).flatMap((pattern) => route(`^(?:${pattern})$`, headers).map((one) => ({ ...one, ...methods }))),
    )
  }
  const tails = plan.rules.map(({ glob }) => globTail(plan.base, glob))
  const except = (count: number): string => (count === 0 ? '' : `(?!(?:${tails.slice(0, count).join('|')})$)`)

  return [
    ...plan.rules.flatMap(({ frame }, i) => route(`^/(${except(i)}(?:${tails[i]}))$`, fileHeaders(plan, besideOwn(own, frame), own))),
    ...route(`^/(${except(tails.length)}.*)$`, fileHeaders(plan, besideOwn(own, plan.frame), own)),
  ]
}

/** What is between the anchors of a `src` of ours is a `source` of `vercel.json`. */
const sourceOf = (src: string): string => src.slice(1, -1)

const readVercelJson = async (projectRoot: string): Promise<string> => {
  const { join } = await import('node:path')

  return readText(join(projectRoot, 'vercel.json'))
}

/**
 * {@link vercelHeaderRoutes} for a build. `vercel build` puts the rules of the
 * project's `vercel.json` after ours, and the last value of a header counts.
 */
export async function vercelSecurityRoutes(
  config: ZeroConfig,
  projectRoot: string,
  only?: readonly VercelServedFile[],
): Promise<VercelHeaderRoute[]> {
  const plan = resolveSecurity(config)
  if (plan === null) return []
  const own = readOwnHeaders(plan, [vercelJsonFile(await readVercelJson(projectRoot))], {
    known: vercelHeaderRoutes(plan, NO_OWN_HEADERS).map(({ src }) => sourceOf(src)),
  })

  return vercelHeaderRoutes(plan, own, only)
}

/**
 * What to add to `vercel.json` for a `mode: 'spa'` build, which Vercel serves
 * from `dist/` without reading a file of ours. `null` when nothing is missing.
 */
export async function vercelJsonNote(config: ZeroConfig, projectRoot: string): Promise<string | null> {
  const there = declaredInVercelJson(await readVercelJson(projectRoot))
  const isThere = (source: string, name: string): boolean =>
    there.some((h) => h.conditional !== true && h.path === source && h.name.toLowerCase() === name.toLowerCase())
  const headers = (await vercelSecurityRoutes(config, projectRoot)).flatMap((route) => {
    const source = sourceOf(route.src)
    const missing = Object.entries(route.headers).filter(([key]) => !isThere(source, key))

    return missing.length === 0 ? [] : [{ source, headers: missing.map(([key, value]) => ({ key, value })) }]
  })
  if (headers.length === 0) return null
  const where = there.length === 0 ? 'to vercel.json' : 'at the start of `headers` in vercel.json, so that your own rules still win'

  return `[Pyreon] Vercel serves a mode: 'spa' build without zero's security headers. Add them ${where}:\n${JSON.stringify({ headers }, null, 2)}`
}

// ─── Hosts without a file of ours ───────────────────────────────────────────

/**
 * The same headers for a server that reads no `_headers` file, as nginx and
 * Caddy directives. `null` with `security: false`.
 */
export function serverSnippet(config: ZeroConfig): string | null {
  const plan = resolveSecurity(config)
  if (plan === null) return null
  const quote = (value: string): string => `"${value.replace(/["\\]/g, '\\$&')}"`
  const headers = missingHeaders(plan, plan.frame, new Headers())
  const perPath = plan.rules.map((rule) => {
    const framing = headerLines(missingHeaders(plan, rule.frame, new Headers()).filter(isFraming))

    return `  # ${plan.base}${rule.glob}: ${framing.length === 0 ? `no ${FRAMING.join(', no ')}` : framing.join(' | ')}`
  })

  return [
    '[Pyreon] Your host sends the security headers of these static files only if it reads `_headers`. For nginx:',
    ...headers.map(([name, value]) => `  add_header ${name} ${quote(value)} always;`),
    'For Caddy:',
    '  header {',
    ...headers.map(([name, value]) => `    ${name} ${quote(value)}`),
    '  }',
    ...(perPath.length > 0 ? ['Different framing headers for some paths:', ...perPath] : []),
  ].join('\n')
}
