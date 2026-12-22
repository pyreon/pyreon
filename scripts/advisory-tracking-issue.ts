// Keep ONE tracking issue in step with the high-severity advisories `main`
// carries, so a pre-existing advisory is visible before anyone tries to
// release.
//
// ## Why
//
// A pull request is judged only on the advisories it introduces
// (`audit-new-advisories.ts`), and `dependency-audit.yml` used to print main's
// set into a step summary nobody reads. On 0.59 the first strict reader was
// the release itself, after the Version PR had merged (parse5
// GHSA-wp8c-jm64-5g84). The Version PR now gets the strict check before merge;
// this issue says, days earlier, that it will be red and why.
//
// ## Contract
//
// `dependency-audit.yml` (push to main + weekly schedule, both on the default
// branch) runs the release's strict invocation with `--json-out`, then this
// script with that file:
//
//   - set non-empty, no open issue  → create it;
//   - set non-empty, issue open     → comment ONLY when the set of advisories
//     changed (one comment per change, never one per push), then rewrite the
//     body when its content changed. In that order: the body holds the set, so
//     a comment that failed after the body was written would never be retried;
//   - set empty, issue open         → comment and close;
//   - set empty, no issue           → nothing.
//
// The issue is found by exact title among OPEN issues authored by
// `github-actions[bot]` (the REST list, not search: search lags creation and
// could open a duplicate). The set lives in a hidden marker in the body.
//
// Every value in the body and the comments is checked against the characters
// its kind can have, and the advisory link is built from the checked GHSA id:
// the audit data comes from the registry, and a crafted URL could otherwise put
// live Markdown, an @mention included, under this repository's name.
// A missing or unreadable advisories file throws: an audit that did not run
// must never close the issue.
//
// Usage: bun scripts/advisory-tracking-issue.ts --advisories <file> --lock bun.lock
//          --repo <owner/repo> --sha <sha> --run-url <url> [--dry-run]

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { Advisory } from './audit-new-advisories'

export const TRACKING_TITLE = '[deps] main carries a high-severity dependency advisory'

/** One locked copy of a package: its version and its `bun.lock` key (the install path). */
export interface Installed {
  version: string
  path: string
}

export interface TrackedAdvisory extends Advisory {
  ghsa: string
  /** Locked copies inside the vulnerable range. */
  installed: Installed[]
  /**
   * The lowest published release outside the vulnerable range and newer than
   * every vulnerable locked copy; `null` when none exists; `undefined` when that
   * is unknown: the registry could not be read, or no locked copy matched.
   */
  fixedVersion: string | null | undefined
}

export interface ExistingIssue {
  number: number
  body: string
}

export type Action =
  | { kind: 'create'; title: string; body: string }
  | { kind: 'edit'; number: number; body: string }
  | { kind: 'comment'; number: number; body: string }
  | { kind: 'close'; number: number }

export interface RunContext {
  sha: string
  runUrl: string
}

/**
 * The two semver operations this needs. The script passes `Bun.semver`; the
 * pure functions take them as a parameter because the tests run under node.
 */
export interface SemverOps {
  satisfies(version: string, range: string): boolean
  order(a: string, b: string): number
}

const ghsaOf = (url: string): string => url.slice(url.lastIndexOf('/') + 1)

/** `name@1.2.3` → `1.2.3`; a workspace, link or git entry → null. */
function versionOf(ident: string, pkg: string): string | null {
  if (!ident.startsWith(`${pkg}@`)) return null
  const v = ident.slice(pkg.length + 1)
  return /^\d+\.\d+\.\d+/.test(v) ? v : null
}

/**
 * Every locked copy of `pkg` inside `range`, read from a parsed `bun.lock`.
 * Matched on the entry's real package name (an npm alias keys it under the
 * alias), so the key is the path the copy is installed at.
 */
export function installedIn(
  lock: { packages?: Record<string, unknown> },
  pkg: string,
  range: string,
  semver: SemverOps,
): Installed[] {
  const out: Installed[] = []
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue
    const version = versionOf(entry[0], pkg)
    if (version === null) continue
    if (range === '' || semver.satisfies(version, range)) out.push({ version, path })
  }

  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * The lowest stable published version that clears every vulnerable copy, or null.
 * Unknown without a copy to compare with: any release below the range would do.
 */
export function fixedVersionFrom(
  published: string[],
  range: string,
  installed: string[],
  semver: SemverOps,
): string | null | undefined {
  if (installed.length === 0) return undefined
  const fixes = published.filter(
    (v) =>
      /^\d+\.\d+\.\d+$/.test(v) &&
      !semver.satisfies(v, range) &&
      installed.every((i) => semver.order(v, i) > 0),
  )
  fixes.sort((a, b) => semver.order(a, b))
  return fixes[0] ?? null
}

const GHSA_ID = /^GHSA(?:-[0-9a-z]{4}){3}$/

/** A package name (old names may hold capitals) or a `bun.lock` install path. */
const NAME_OR_PATH = /^[\w@.~/-]+$/

const VERSION = /^\d+\.\d+\.\d+[\w.+-]*$/

const SEVERITIES = new Set(['low', 'moderate', 'high', 'critical'])

/** `text` as a code span if it is what it claims to be, else a fixed placeholder. */
const code = (text: string, shape: RegExp): string => (shape.test(text) ? `\`${text}\`` : '(unreadable)')

/** The GHSA id if it is one, else the registry's numeric advisory id. */
const advisoryId = (a: { ghsa: string; id: number }): string => (GHSA_ID.test(a.ghsa) ? a.ghsa : `id-${Math.trunc(a.id)}`)

const advisoryCell = (a: { ghsa: string; id: number }): string => {
  const id = advisoryId(a)
  return id === a.ghsa ? `[${id}](https://github.com/advisories/${id})` : `no valid GHSA id (${id})`
}

/** One member of a set, as `setKey` writes it. */
const SET_MEMBER = /^[\w@.~/-]+#[\w-]+$/

/** Identity of a set: package + advisory, sorted, so order and details never count as a change. */
export function setKey(list: Array<{ pkg: string; ghsa: string; id: number }>): string {
  const keys = list.map((a) => `${NAME_OR_PATH.test(a.pkg) ? a.pkg : 'unreadable'}#${advisoryId(a)}`)
  return [...new Set(keys)].sort().join(',')
}

const MARKER = /<!-- advisory-set: ([^>]*) -->/

export function markerOf(body: string): string | null {
  return MARKER.exec(body)?.[1]?.trim() ?? null
}

/** The run line changes on every push; it never counts as a content change. */
const RUN_LINE = /^Last updated by .*$/m

const fixedCell = (f: string | null | undefined): string =>
  f === undefined ? 'unknown' : f === null ? 'no fixed release' : `yes, ${f}`

export function renderBody(list: TrackedAdvisory[], ctx: RunContext): string {
  const rows = list.map((a) => {
    const versions = [...new Set(a.installed.map((i) => (VERSION.test(i.version) ? i.version : '(unreadable)')))].join(', ') || '?'
    const paths = a.installed.map((i) => code(i.path, NAME_OR_PATH)).join('<br>') || '?'
    const severity = SEVERITIES.has(a.severity) ? a.severity : 'unknown'
    return `| ${code(a.pkg, NAME_OR_PATH)} | ${versions} | ${paths} | ${advisoryCell(a)} | ${severity} | ${fixedCell(a.fixedVersion)} |`
  })

  return [
    `<!-- advisory-set: ${setKey(list)} -->`,
    '`main`\'s lockfile carries high-severity dependency advisories that the release checks before',
    'publishing (`bun scripts/audit-new-advisories.ts --level high` in `release.yml`). Until they are',
    'cleared, `Release Build` is red on the Version PR (`changeset-release/main`) and nothing can be',
    'published. Ordinary pull requests are not blocked: they fail only on advisories they introduce.',
    '',
    '| Package | Vulnerable version | Lockfile path | Advisory | Severity | Fixed version |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    'To clear one: bump the dependency that pulls it in, or add a root `overrides` entry for the fixed',
    'version. Only when NO fixed release exists may `scripts/advisory-acceptances.json` record it, with a',
    'reason and an expiry at most 30 days out. Never bypass the release step. See "Release and workflow',
    'scripts" in `.agents/rules/workflow.md`.',
    '',
    'After the fix has merged, run the `Release` workflow on `main` by hand (Actions, Release, Run',
    'workflow). It starts by itself only when a changeset changes, and a lockfile-only fix has none, so',
    'until then the Version PR stays on the old lockfile. Re-running its red `Release Build` does not',
    'help: that tests the old merge commit again.',
    '',
    'Managed by `dependency-audit.yml` (`scripts/advisory-tracking-issue.ts`): the body follows every run',
    'on `main`, a comment is added only when the set changes, and the issue closes itself when the set is',
    'empty.',
    '',
    `Last updated by ${ctx.runUrl} on \`${ctx.sha.slice(0, 9)}\`.`,
  ].join('\n')
}

const sameContent = (a: string, b: string): boolean =>
  a.replace(RUN_LINE, '').trim() === b.replace(RUN_LINE, '').trim()

/** What to do to the tracking issue, given the open one (if any) and the current strict set. */
export function planActions(existing: ExistingIssue | null, list: TrackedAdvisory[], ctx: RunContext): Action[] {
  const at = `\`${ctx.sha.slice(0, 9)}\` (${ctx.runUrl})`
  if (list.length === 0) {
    if (!existing) return []
    return [
      { kind: 'comment', number: existing.number, body: `No high-severity advisories on ${at}. Closing.` },
      { kind: 'close', number: existing.number },
    ]
  }
  const body = renderBody(list, ctx)
  if (!existing) return [{ kind: 'create', title: TRACKING_TITLE, body }]
  const actions: Action[] = []
  const before = (markerOf(existing.body) ?? '').split(',').filter((k) => SET_MEMBER.test(k))
  const now = setKey(list).split(',')
  const added = now.filter((k) => !before.includes(k))
  const removed = before.filter((k) => !now.includes(k))
  if (added.length || removed.length) {
    const fmt = (ks: string[]) => ks.map((k) => `\`${k.replace('#', ' ')}\``).join(', ')
    const parts = [`The advisory set changed on ${at}.`]
    if (added.length) parts.push(`New: ${fmt(added)}.`)
    if (removed.length) parts.push(`Cleared: ${fmt(removed)}.`)
    actions.push({ kind: 'comment', number: existing.number, body: parts.join(' ') })
  }
  // Last: the body's marker records that the change was reported.
  if (!sameContent(existing.body, body)) actions.push({ kind: 'edit', number: existing.number, body })

  return actions
}

/** A valid npm package name, scoped or not (lowercase, URL-safe characters). */
const NPM_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/

/**
 * The registry document URL for `pkg`, or null for anything that is not a
 * valid npm package name: the name comes from `bun audit` output, and only a
 * real package name may reach the request.
 */
export function registryUrl(pkg: string): string | null {
  if (pkg.length > 214 || !NPM_NAME.test(pkg)) return null

  return `https://registry.npmjs.org/${encodeURIComponent(pkg)}`
}

// ─── IO ─────────────────────────────────────────────────────────────────────

async function publishedVersions(pkg: string): Promise<string[] | undefined> {
  const url = registryUrl(pkg)
  if (url === null) return undefined
  try {
    const res = await fetch(url, {
      headers: { accept: 'application/vnd.npm.install-v1+json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return undefined
    const doc = (await res.json()) as { versions?: Record<string, unknown> }

    return Object.keys(doc.versions ?? {})
  } catch {
    return undefined
  }
}

function gh(args: string[], input?: string): string {
  const r = spawnSync('gh', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) {
    throw new Error(`[advisory-tracking-issue] gh ${args.slice(0, 2).join(' ')} failed (exit ${r.status}):\n${r.stderr}`)
  }

  return r.stdout
}

/** An open issue as the REST list gives it, reduced to what the choice needs. */
export interface ListedIssue {
  number: number
  title: string
  body: string | null
  /** The login that opened it; null for a deleted account. */
  author: string | null
  /** The issues endpoint lists pull requests too. */
  isPullRequest: boolean
}

/**
 * The tracking issue among the open ones: the exact title, opened by the
 * workflow's own bot, not a pull request; the oldest when there are two. This
 * script rewrites and closes what it returns, so anything else must not match.
 */
export function trackingIssueAmong(issues: ListedIssue[]): ExistingIssue | null {
  const [first] = issues
    .filter((i) => i.title === TRACKING_TITLE && i.author === 'github-actions[bot]' && !i.isPullRequest)
    .sort((a, b) => a.number - b.number)

  return first ? { number: first.number, body: first.body ?? '' } : null
}

function findOpenIssue(repo: string): ExistingIssue | null {
  // `--paginate --jq` prints one JSON object per line across every page.
  const out = gh([
    'api',
    '--paginate',
    `repos/${repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100`,
    '--jq',
    '.[] | {number, title, body, author: .user.login, isPullRequest: (.pull_request != null)}',
  ])
  const lines = out.split('\n').filter((l) => l.trim() !== '')

  return trackingIssueAmong(lines.map((l) => JSON.parse(l) as ListedIssue))
}

function apply(repo: string, action: Action): void {
  switch (action.kind) {
    case 'create':
      gh(['issue', 'create', '--repo', repo, '--title', action.title, '--body-file', '-'], action.body)
      return
    case 'edit':
      gh(['issue', 'edit', String(action.number), '--repo', repo, '--body-file', '-'], action.body)
      return
    case 'comment':
      gh(['issue', 'comment', String(action.number), '--repo', repo, '--body-file', '-'], action.body)
      return
    case 'close':
      gh(['issue', 'close', String(action.number), '--repo', repo])
  }
}

/**
 * The Bun runtime APIs `main` uses, read off `globalThis`: this file is also
 * typechecked through the test-utils tests, whose tsconfig has no Bun types.
 */
interface BunRuntime {
  semver: SemverOps
  JSONC: { parse(text: string): unknown }
}

async function main(argv: string[]): Promise<number> {
  const bun = (globalThis as unknown as { Bun: BunRuntime }).Bun
  const arg = (name: string): string | undefined => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const file = arg('--advisories')
  const lockPath = arg('--lock') ?? 'bun.lock'
  const repo = arg('--repo')
  const sha = arg('--sha')
  const runUrl = arg('--run-url')
  if (!file || !repo || !sha || !runUrl) {
    console.error('[advisory-tracking-issue] needs --advisories, --repo, --sha and --run-url')
    return 2
  }
  // Throws on a missing file: the audit did not finish, so nothing may close.
  const { blocking } = JSON.parse(readFileSync(file, 'utf8')) as { blocking: Advisory[] }
  const lock = bun.JSONC.parse(readFileSync(lockPath, 'utf8')) as { packages?: Record<string, unknown> }

  const list: TrackedAdvisory[] = []
  for (const a of blocking) {
    const installed = installedIn(lock, a.pkg, a.vulnerableVersions, bun.semver)
    const published = await publishedVersions(a.pkg)
    list.push({
      ...a,
      ghsa: ghsaOf(a.url),
      installed,
      fixedVersion:
        published === undefined
          ? undefined
          : fixedVersionFrom(
              published,
              a.vulnerableVersions,
              installed.map((i) => i.version),
              bun.semver,
            ),
    })
  }

  const existing = findOpenIssue(repo)
  const actions = planActions(existing, list, { sha, runUrl })
  console.log(
    `Strict set: ${setKey(list) || '(empty)'}; open tracking issue: ${existing ? `#${existing.number}` : 'none'}; ` +
      `actions: ${actions.map((a) => a.kind).join(', ') || 'none'}`,
  )
  if (argv.includes('--dry-run')) {
    for (const a of actions) console.log(JSON.stringify(a, null, 2))
    return 0
  }
  for (const a of actions) apply(repo, a)

  return 0
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
