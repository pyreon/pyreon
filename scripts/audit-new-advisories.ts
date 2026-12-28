// Fail a PR on high-severity dependency advisories THE PR INTRODUCES — not on
// advisories that already exist on its base.
//
// ## Why this gate exists
//
// `Release Build` ran a bare `bun audit --audit-level=high` on every PR. The
// advisory database changes on its own schedule, independently of any PR, so
// the morning two advisories were published against transitive dependencies
// already in main's lockfile (`follow-redirects` via axios, `joi`), EVERY open
// PR turned red at once — PRs touching nothing but docs included. `Release
// Build` is required, so nothing could merge until someone landed a lockfile
// bump: main went four days without a single merge (2026-10-29 → 11-02), and
// the native compile-verdict cache, which only main can publish, went stale
// with it, making every native PR's validation lane several times slower.
//
// A PR cannot be held responsible for the state of the world. What it IS
// responsible for is not making the lockfile worse. So on a pull request:
//
//   - an advisory present in the PR's lockfile and ABSENT from the base's
//     lockfile is the PR's doing → fail;
//   - an advisory present in both is pre-existing → `::warning::` + summary,
//     never a red check. `dependency-audit.yml` (main push + weekly) and the
//     non-PR runs of this script own it.
//
// Off a pull request (push to main, release), there is no base to compare
// against and the full set is enforced: main must not ship a known high.
//
// ## The version PR is judged like the release
//
// The changesets Version PR (head branch `changeset-release/main`) is the one
// pull request whose merge publishes. Judged introduced-only, it went green on
// 0.59 with parse5 GHSA-wp8c-jm64-5g84 already on main, was merged, and the
// release then stopped at this script's strict step in `release.yml` with
// nothing published. So `auditMode` gives that PR the strict, full-set check
// the release runs: `Release Build` (required) goes red BEFORE the merge.
// The head branch name is the only input, and a fork can name its branch the
// same; that is harmless, because strict mode is a superset of introduced-only
// (every introduced advisory is also in the full set) and the check is
// read-only with no secret or write token. Every other PR keeps the
// introduced-only rule above.
//
// `--json-out <file>` (strict runs only) writes the blocking set after a
// successful audit, for `scripts/advisory-tracking-issue.ts`, which keeps one
// tracking issue in step with main's strict set from `dependency-audit.yml`.
//
// A pull request whose `bun.lock` is the base's own cannot introduce anything,
// so it passes without asking the registry: otherwise an outage of the advisory
// service would turn every open PR red (this check is required).
//
// `bun audit` reads only `bun.lock` (verified: a lockfile beside a stub
// `package.json` yields the byte-identical advisory set to a full checkout), so
// the base is audited from `git show <base>:bun.lock` in a scratch directory —
// no second checkout, no install.
//
// ## Advisories with no fixed release
//
// Strict mode has one failure it cannot be allowed to have: an advisory whose
// vulnerable range covers EVERY published version. No lockfile bump clears it,
// so main and the release workflow stay red until upstream ships, and a gate
// that is red for a reason nobody can act on hides the next real failure
// (GHSA-fc5q-39xc-vjpf, picomatch `<=4.0.7` with 4.0.7 the newest release,
// kept `Release Build` and the release PR red on main).
//
// `scripts/advisory-acceptances.json` records such an advisory, and an entry
// holds only while BOTH are true:
//
//   - the advisory's vulnerable range is still the one that was reviewed. A
//     fixed release changes the range (`<=4.0.7` becomes `<4.0.8`), the entry
//     stops matching, and the gate fails again until the lockfile is bumped;
//   - it has not passed `expires`, at most 30 days after `accepted`, so nothing
//     is waved through indefinitely.
//
// An accepted advisory is still printed as a `::warning::` on every run.
//
// Usage: bun scripts/audit-new-advisories.ts [--base <git-ref>] [--level high] [--json-out <file>]
//        bun scripts/audit-new-advisories.ts --print-mode --event <event> --head-ref <branch>

import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type Severity = 'low' | 'moderate' | 'high' | 'critical'

const RANK: Record<string, number> = { low: 0, moderate: 1, high: 2, critical: 3 }

export interface Advisory {
  pkg: string
  id: number
  severity: string
  title: string
  url: string
  /** The advisory's vulnerable range, as `bun audit` reports it. */
  vulnerableVersions: string
}

/** The head branch changesets/action opens the Version PR from. */
export const RELEASE_PR_BRANCH = 'changeset-release/main'

/**
 * `strict`: every advisory at the level blocks (what `release.yml` enforces
 * before publishing). `introduced`: only advisories absent from the base block.
 */
export type AuditMode = 'strict' | 'introduced'

/**
 * Which check a CI run gets, from the event name and the pull request's head
 * branch (`github.head_ref`, empty off a pull request). Only an ordinary pull
 * request or a merge group is judged on its diff; the Version PR, pushes, the
 * schedule and any event this does not know get the full set (fail closed).
 */
export function auditMode(event: string, headRef: string): AuditMode {
  if (event === 'pull_request') return headRef === RELEASE_PR_BRANCH ? 'strict' : 'introduced'
  if (event === 'merge_group') return 'introduced'
  return 'strict'
}

/** One reviewed advisory that has no fixed release yet. */
export interface Acceptance {
  /** Package name as `bun audit` keys it. */
  pkg: string
  /** GHSA id, the last segment of the advisory URL. */
  ghsa: string
  /** The vulnerable range that was reviewed; the entry lapses when it changes. */
  vulnerableVersions: string
  /** ISO date the entry was reviewed. */
  accepted: string
  /** ISO date after which the entry no longer holds. */
  expires: string
  /** Why the exposure is tolerable until a fix ships. */
  reason: string
}

export const ACCEPTANCES_FILE = join(import.meta.dirname, 'advisory-acceptances.json')

/** Longest an entry may stand before someone has to look again. */
export const MAX_ACCEPTANCE_DAYS = 30

const DAY_MS = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Problems with the acceptance list itself; empty when it is well-formed. */
export function acceptanceProblems(list: Acceptance[]): string[] {
  const problems: string[] = []
  for (const a of list) {
    const where = `${a.pkg} ${a.ghsa}`
    for (const field of ['pkg', 'ghsa', 'vulnerableVersions', 'reason'] as const) {
      if (typeof a[field] !== 'string' || a[field].trim() === '') problems.push(`${where}: ${field} is empty`)
    }
    if (!ISO_DATE.test(a.accepted) || !ISO_DATE.test(a.expires)) {
      problems.push(`${where}: accepted and expires must be YYYY-MM-DD`)
      continue
    }
    const days = (Date.parse(a.expires) - Date.parse(a.accepted)) / DAY_MS
    if (!(days > 0 && days <= MAX_ACCEPTANCE_DAYS)) {
      problems.push(`${where}: expires must be 1-${MAX_ACCEPTANCE_DAYS} days after accepted (is ${days})`)
    }
  }

  return problems
}

const ghsaOf = (a: Advisory): string => a.url.slice(a.url.lastIndexOf('/') + 1)

/**
 * Split advisories into the ones that block and the ones a live acceptance
 * covers. `lapsed` lists entries that name a reported advisory but no longer
 * hold, with the reason, so the failure says what to do.
 */
export function applyAcceptances(
  list: Advisory[],
  acceptances: Acceptance[],
  today: string,
): { blocking: Advisory[]; accepted: Advisory[]; lapsed: string[] } {
  const blocking: Advisory[] = []
  const accepted: Advisory[] = []
  const lapsed: string[] = []
  for (const a of list) {
    const entry = acceptances.find((e) => e.pkg === a.pkg && e.ghsa === ghsaOf(a))
    if (!entry) {
      blocking.push(a)
    } else if (entry.vulnerableVersions !== a.vulnerableVersions) {
      blocking.push(a)
      lapsed.push(
        `${a.pkg} ${entry.ghsa}: the vulnerable range changed from "${entry.vulnerableVersions}" to ` +
          `"${a.vulnerableVersions}", so a fixed release probably exists. Bump the lockfile and delete the entry.`,
      )
    } else if (today > entry.expires) {
      blocking.push(a)
      lapsed.push(
        `${a.pkg} ${entry.ghsa}: the acceptance expired on ${entry.expires}. Review the advisory again ` +
          `and renew the entry, or remove the dependency.`,
      )
    } else {
      accepted.push(a)
    }
  }

  return { blocking, accepted, lapsed }
}

function loadAcceptances(): Acceptance[] {
  const list = JSON.parse(readFileSync(ACCEPTANCES_FILE, 'utf8')) as Acceptance[]
  const problems = acceptanceProblems(list)
  if (problems.length) {
    throw new Error(`[audit-new-advisories] ${ACCEPTANCES_FILE} is malformed:\n  ${problems.join('\n  ')}`)
  }

  return list
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const stringOrAbsent = (v: unknown): v is string | undefined => v === undefined || typeof v === 'string'

function toAdvisory(pkg: string, raw: unknown): Advisory {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'number' ||
    typeof raw.severity !== 'string' ||
    !stringOrAbsent(raw.title) ||
    !stringOrAbsent(raw.url) ||
    !stringOrAbsent(raw.vulnerable_versions)
  ) {
    throw new Error(`an entry of ${JSON.stringify(pkg)} is not an advisory`)
  }

  return {
    pkg,
    id: raw.id,
    severity: raw.severity,
    title: raw.title ?? '',
    url: raw.url ?? '',
    vulnerableVersions: raw.vulnerable_versions ?? '',
  }
}

/**
 * Flatten `bun audit --json` output (`{ [pkg]: Advisory[] }`) to a list.
 * Throws on any other shape: skipping a value this does not understand is how
 * `{"parse5":{"items":[…]}}` once read as "no advisories".
 */
export function parseAudit(json: string): Advisory[] {
  const data: unknown = JSON.parse(json)
  if (!isRecord(data)) throw new Error('the top level is not an object')

  return Object.entries(data).flatMap(([pkg, list]) => {
    if (!Array.isArray(list)) throw new Error(`${JSON.stringify(pkg)} is not a list of advisories`)
    return list.map((raw) => toAdvisory(pkg, raw))
  })
}

/** Advisories at or above `level`. An unknown severity is kept (fail closed). */
export function atLeast(list: Advisory[], level: Severity): Advisory[] {
  const min = RANK[level]!
  return list.filter((a) => (RANK[a.severity] ?? Number.POSITIVE_INFINITY) >= min)
}

const keyOf = (a: Advisory): string => `${a.pkg}#${a.id}`

/**
 * Split head's advisories into the ones the change INTRODUCED and the ones
 * already present on the base. Identity is package + advisory id, so a PR that
 * moves a vulnerable package to another still-vulnerable version is not "new",
 * while a PR that pulls a vulnerable package in for the first time is.
 */
export function diffAdvisories(
  head: Advisory[],
  base: Advisory[],
): { introduced: Advisory[]; preexisting: Advisory[] } {
  const baseKeys = new Set(base.map(keyOf))
  const introduced: Advisory[] = []
  const preexisting: Advisory[] = []
  for (const a of head) (baseKeys.has(keyOf(a)) ? preexisting : introduced).push(a)

  return { introduced, preexisting }
}

/** One finished (or killed) `bun audit --json` process. */
export interface AuditRun {
  stdout: string
  stderr: string
  /** `null` when a signal ended it. */
  status: number | null
  /** The spawn error code: `ETIMEDOUT`, `ENOBUFS`, `ENOENT`, … */
  errorCode?: string | undefined
}

/** `bun audit` gave no verdict. Never "clean": every caller fails on it. */
export class AuditDidNotRun extends Error {
  constructor(
    message: string,
    /** The advisory service is the cause, so the same commit can pass later. */
    readonly outage: boolean,
  ) {
    super(message)
  }
}

/**
 * How bun 1.4 reports a service that did not give a usable answer (each line
 * recorded against a local fake registry): a refused connection, a 5xx, 408 or
 * 429, an empty body, a body that is not JSON, JSON of the wrong shape. A
 * lockfile problem and any other 4xx are not outages: re-running does not clear
 * them.
 */
const SERVICE_FAILURE =
  /^error: (?:POST \S+ - (?:5\d\d|408|429|[A-Za-z]\w*)\s*$|\S+ returned a non-JSON audit response|(?:invalid|empty) audit response)|^warn: .* did not answer the audit request \((?:5\d\d|408|429|\D[^)]*)\)/m

/**
 * bun leaves out the packages of a SCOPED registry that fails (`bunfig.toml`
 * `[install.scopes]`): it warns, prints the advisories of the others, or `{}`,
 * and exits 0.
 */
const SKIPPED_REGISTRY = /^warn: .* did not answer the audit request/m

/**
 * Read one `bun audit --json` result. One rule decides whether the audit RAN:
 *
 *   - the process ended by itself, inside the deadline;
 *   - every registry answered (bun skips a scoped one that does not);
 *   - stdout is a JSON object whose every value is a list of advisories;
 *   - a non-zero exit comes with at least one advisory.
 *
 * bun exits 1 both when it found an advisory and when it failed, so the exit
 * code alone is no verdict, and neither is the JSON alone: handed
 * `{"error":"service degraded"}` or `[]` by the registry, bun prints that body
 * and exits 1, and both read as "no advisories" until 2026-12-22. An
 * unreachable registry prints nothing at all, which read as clean too: the
 * release's strict step passed a lockfile that carried parse5
 * GHSA-wp8c-jm64-5g84. Anything outside the rule throws, so the gate fails and
 * the tracking issue is left alone.
 */
export function readAuditOutput(run: AuditRun, where: string): Advisory[] {
  const timedOut = run.errorCode === 'ETIMEDOUT'
  const fail = (what: string) =>
    new AuditDidNotRun(
      `[audit-new-advisories] \`bun audit\` ${what} in ${where} (exit ${run.status}), so the audit did not run.` +
        (run.stderr.trim() === '' ? '' : `\nstderr:\n${run.stderr.trim().slice(0, 2000)}`),
      timedOut || SERVICE_FAILURE.test(run.stderr),
    )
  if (timedOut) throw fail(`gave no answer within ${AUDIT_TIMEOUT_MS / 1000} s`)
  if (run.errorCode !== undefined) throw fail(`could not be run (${run.errorCode})`)
  if (run.status === null) throw fail('was killed')
  if (run.stdout.trim() === '') throw fail('printed nothing')
  if (SKIPPED_REGISTRY.test(run.stderr)) throw fail('left out the packages of a registry that did not answer')
  let list: Advisory[]
  try {
    list = parseAudit(run.stdout)
  } catch (err) {
    throw fail(`printed something other than advisories (${(err as Error).message})`)
  }
  if (run.status !== 0 && list.length === 0) throw fail('failed without naming an advisory')

  return list
}

/** A silent registry held `bun audit` for over 90 s; a normal run takes about one. */
const AUDIT_TIMEOUT_MS = 60_000

/** The waits before the second and the third try of an outage. */
const RETRY_DELAYS_MS = [5_000, 15_000]

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

export function bunAudit(cwd: string, timeout = AUDIT_TIMEOUT_MS): AuditRun {
  const r = spawnSync('bun', ['audit', '--json'], {
    cwd,
    encoding: 'utf8',
    timeout,
    killSignal: 'SIGKILL',
    maxBuffer: 64 * 1024 * 1024,
  })

  return {
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    status: r.status,
    errorCode: r.error ? ((r.error as NodeJS.ErrnoException).code ?? r.error.message) : undefined,
  }
}

/** Audit `where`, up to three times while the advisory service is at fault. */
export function auditDir(where: string, run: (cwd: string) => AuditRun = bunAudit, wait = sleep): Advisory[] {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return readAuditOutput(run(where), where)
    } catch (err) {
      if (!(err instanceof AuditDidNotRun && err.outage)) throw err
      console.log(`The advisory service gave no usable answer; trying again in ${delay / 1000} s.`)
      wait(delay)
    }
  }

  return readAuditOutput(run(where), where)
}

const lockAt = (ref: string): string =>
  execFileSync('git', ['show', `${ref}:bun.lock`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

function auditLock(lock: string): Advisory[] {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-audit-base-'))
  try {
    writeFileSync(join(dir, 'bun.lock'), lock)
    writeFileSync(join(dir, 'package.json'), '{"name":"audit-base","private":true}\n')
    return auditDir(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const line = (a: Advisory): string => `${a.severity} ${a.pkg}: ${a.title} ${a.url}`.trim()

/**
 * A GitHub annotation. Advisory titles come from the registry: an unescaped
 * line break in one would start a new line, and so a workflow command.
 */
export function annotation(kind: 'error' | 'warning', text: string): string {
  return `::${kind}::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`
}

function summary(md: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY
  if (file) appendFileSync(file, `${md}\n`)
}

/** Every advisory blocks. Called only with a verdict: a missing `jsonOut` means the audit failed, never "clean". */
function judgeStrict(blocking: Advisory[], level: Severity, jsonOut: string | undefined): number {
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ level, blocking }, null, 2)}\n`)
  if (blocking.length === 0) {
    console.log(`No ${level}+ advisories.`)

    return 0
  }
  for (const a of blocking) console.log(annotation('error', line(a)))
  summary(`## Dependency advisories (${level}+)\n\n${blocking.map((a) => `- ${line(a)}`).join('\n')}`)

  return 1
}

function runGate(argv: string[]): number {
  const arg = (name: string): string | undefined => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  if (argv.includes('--print-mode')) {
    const event = arg('--event')
    if (!event) {
      console.error('[audit-new-advisories] --print-mode needs --event <github.event_name>')
      return 2
    }
    console.log(auditMode(event, arg('--head-ref') ?? ''))

    return 0
  }
  const level = (arg('--level') ?? 'high') as Severity
  if (!(level in RANK)) {
    console.error(`[audit-new-advisories] unknown --level ${level}`)
    return 2
  }
  const base = arg('--base')
  const jsonOut = arg('--json-out')
  if (jsonOut && base) {
    console.error('[audit-new-advisories] --json-out reports the strict set; it cannot be combined with --base')
    return 2
  }

  const acceptances = loadAcceptances()
  const baseLock = base ? lockAt(base) : null
  if (baseLock === readFileSync('bun.lock', 'utf8')) {
    const same = `\`bun.lock\` is the one on \`${base}\`: this change introduces no advisory, so none was looked up.`
    console.log(same)
    summary(`## Dependency advisories (${level}+)\n\n${same}`)

    return 0
  }

  const today = new Date().toISOString().slice(0, 10)
  const { blocking: head, accepted, lapsed } = applyAcceptances(
    atLeast(auditDir(process.cwd()), level),
    acceptances,
    today,
  )
  for (const a of accepted) console.log(annotation('warning', `accepted, no fixed release yet: ${line(a)}`))
  for (const l of lapsed) console.log(annotation('error', `acceptance no longer holds: ${l}`))
  if (accepted.length)
    {summary(
      `## Accepted advisories with no fixed release\n\n${accepted.map((a) => `- ${line(a)}`).join('\n')}\n\n` +
        'Recorded in `scripts/advisory-acceptances.json`; each entry lapses when a fix ships or on its expiry date.',
    )}

  if (baseLock === null) return judgeStrict(head, level, jsonOut)

  const { introduced, preexisting } = diffAdvisories(head, atLeast(auditLock(baseLock), level))

  for (const a of preexisting) console.log(annotation('warning', `pre-existing on ${base}: ${line(a)}`))
  for (const a of introduced) console.log(annotation('error', `introduced by this change: ${line(a)}`))

  const parts = [`## Dependency advisories (${level}+) vs \`${base}\``]
  parts.push(
    introduced.length
      ? `### Introduced by this change — blocking\n\n${introduced.map((a) => `- ${line(a)}`).join('\n')}`
      : '### Introduced by this change\n\nNone.',
  )
  if (preexisting.length)
    {parts.push(
      `### Already on the base — not blocking this PR\n\n${preexisting
        .map((a) => `- ${line(a)}`)
        .join('\n')}\n\nThese are tracked by \`dependency-audit.yml\` and enforced on pushes to main.`,
    )}
  summary(parts.join('\n\n'))

  if (introduced.length) return 1
  console.log(
    `No ${level}+ advisories introduced (${preexisting.length} pre-existing on ${base}, reported above).`,
  )

  return 0
}

/** `runGate`, with an audit that did not run reported as what it is: red, and not a finding. */
function main(argv: string[]): number {
  try {
    return runGate(argv)
  } catch (err) {
    if (!(err instanceof AuditDidNotRun)) throw err
    const advice = err.outage
      ? 'The npm advisory service is not answering properly (an outage, not a finding about this change). Re-run this job later.\n'
      : ''
    console.log(annotation('error', `${advice}${err.message}`))

    return 1
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
