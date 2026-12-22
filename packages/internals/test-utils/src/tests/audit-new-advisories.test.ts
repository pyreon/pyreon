// The PR dependency-advisory gate.
//
// A bare `bun audit --audit-level=high` in a required PR check reds EVERY open
// PR the moment an advisory is published against a dependency already on main
// — PRs that touch nothing but docs included. In 2026-10/11 that froze merges
// for four days. The gate now blocks only what a PR introduces.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ACCEPTANCES_FILE,
  type Acceptance,
  type Advisory,
  acceptanceProblems,
  applyAcceptances,
  atLeast,
  auditMode,
  diffAdvisories,
  parseAudit,
  readAuditOutput,
  RELEASE_PR_BRANCH,
} from '../../../../../scripts/audit-new-advisories'
import { evaluate, isMap, parseWorkflowYaml, type YamlMap, type YamlValue } from '../../../../../scripts/workflow-yaml'

const adv = (pkg: string, id: number, severity = 'high'): Advisory => ({
  pkg,
  id,
  severity,
  title: `${pkg} issue`,
  url: `https://github.com/advisories/GHSA-${pkg}`,
  vulnerableVersions: '<=1.0.0',
})

describe('parseAudit', () => {
  it('flattens the `{ pkg: Advisory[] }` shape bun audit emits', () => {
    const json = JSON.stringify({
      'follow-redirects': [{ id: 1, severity: 'high', title: 't', url: 'u' }],
      joi: [
        { id: 2, severity: 'high', title: 't2', url: 'u2' },
        { id: 3, severity: 'moderate', title: 't3', url: 'u3' },
      ],
    })
    expect(parseAudit(json).map((a) => `${a.pkg}#${a.id}`)).toEqual([
      'follow-redirects#1',
      'joi#2',
      'joi#3',
    ])
  })

  it('treats empty output as no advisories', () => {
    expect(parseAudit('')).toEqual([])
    expect(parseAudit('{}')).toEqual([])
  })

  it('throws on non-JSON so a failed audit cannot read as clean', () => {
    expect(() => parseAudit('error: registry unreachable')).toThrow()
  })
})

// bun 1.4: a clean tree prints `{}`; a failed audit (registry unreachable,
// missing or malformed lockfile) prints NOTHING and exits 1. Empty output once
// read as clean, so the release's strict step passed a parse5 lockfile with
// the registry unreachable.
describe('readAuditOutput', () => {
  it('reads a clean audit (`{}`) as no advisories', () => {
    expect(readAuditOutput('{}\n', '', 0, 'here')).toEqual([])
  })

  it('reads advisories from the JSON whatever the exit code', () => {
    const json = JSON.stringify({ parse5: [{ id: 1, severity: 'high', url: 'u', vulnerable_versions: '<8.1.1' }] })
    expect(readAuditOutput(json, '', 1, 'here').map((a) => a.pkg)).toEqual(['parse5'])
  })

  it('throws on empty output, so an audit that did not run cannot read as clean', () => {
    const err = 'error: POST http://127.0.0.1:9/-/npm/v1/security/advisories/bulk - ConnectionRefused'
    expect(() => readAuditOutput('', err, 1, 'here')).toThrow(/printed nothing[\s\S]*ConnectionRefused/)
    expect(() => readAuditOutput('  \n', 'error: missing lockfile, nothing to audit', 1, 'here')).toThrow(
      /printed nothing/,
    )
  })

  it('throws on output that is not JSON', () => {
    expect(() => readAuditOutput('error: ParserError', '', 1, 'here')).toThrow(/produced no JSON/)
  })
})

describe('atLeast', () => {
  const list = [adv('a', 1, 'low'), adv('b', 2, 'moderate'), adv('c', 3, 'high'), adv('d', 4, 'critical')]

  it('keeps high and critical at level high', () => {
    expect(atLeast(list, 'high').map((a) => a.pkg)).toEqual(['c', 'd'])
  })

  it('keeps an unknown severity (fail closed)', () => {
    expect(atLeast([adv('x', 9, 'severe')], 'high')).toHaveLength(1)
  })
})

describe('diffAdvisories', () => {
  it('a pre-existing advisory is NOT attributed to the PR', () => {
    // The 2026-11 shape: both advisories already in main's lockfile.
    const base = [adv('follow-redirects', 1), adv('joi', 2)]
    const head = [adv('follow-redirects', 1), adv('joi', 2)]
    const { introduced, preexisting } = diffAdvisories(head, base)
    expect(introduced).toEqual([])
    expect(preexisting).toHaveLength(2)
  })

  it('an advisory absent from the base IS the PR\'s doing', () => {
    const { introduced } = diffAdvisories([adv('joi', 2), adv('evil', 7)], [adv('joi', 2)])
    expect(introduced.map((a) => a.pkg)).toEqual(['evil'])
  })

  it('identity is package + id: the same id on another package is new', () => {
    const { introduced } = diffAdvisories([adv('b', 1)], [adv('a', 1)])
    expect(introduced).toHaveLength(1)
  })

  it('a PR that fixes advisories introduces nothing', () => {
    expect(diffAdvisories([], [adv('joi', 2)]).introduced).toEqual([])
  })
})

describe('applyAcceptances', () => {
  const entry: Acceptance = {
    pkg: 'glob',
    ghsa: 'GHSA-glob',
    vulnerableVersions: '<=1.0.0',
    accepted: '2026-11-18',
    expires: '2026-12-18',
    reason: 'no fixed release',
  }

  it('an advisory with a live entry does not block', () => {
    const r = applyAcceptances([adv('glob', 1)], [entry], '2026-11-20')
    expect(r.blocking).toEqual([])
    expect(r.accepted).toHaveLength(1)
    expect(r.lapsed).toEqual([])
  })

  it('an advisory with no entry blocks', () => {
    const r = applyAcceptances([adv('other', 2)], [entry], '2026-11-20')
    expect(r.blocking.map((a) => a.pkg)).toEqual(['other'])
    expect(r.accepted).toEqual([])
  })

  it('the entry lapses when the vulnerable range changes (a fix shipped)', () => {
    const fixed = { ...adv('glob', 1), vulnerableVersions: '<1.0.1' }
    const r = applyAcceptances([fixed], [entry], '2026-11-20')
    expect(r.blocking).toHaveLength(1)
    expect(r.lapsed[0]).toContain('Bump the lockfile')
  })

  it('the entry holds on its expiry date and lapses the day after', () => {
    expect(applyAcceptances([adv('glob', 1)], [entry], '2026-12-18').blocking).toEqual([])
    const r = applyAcceptances([adv('glob', 1)], [entry], '2026-12-19')
    expect(r.blocking).toHaveLength(1)
    expect(r.lapsed[0]).toContain('expired on 2026-12-18')
  })

  it('an entry for the same GHSA on another package does not apply', () => {
    const other = { ...adv('glob', 1), pkg: 'globber' }
    expect(applyAcceptances([other], [entry], '2026-11-20').blocking).toHaveLength(1)
  })
})

describe('acceptanceProblems', () => {
  const ok: Acceptance = {
    pkg: 'glob',
    ghsa: 'GHSA-glob',
    vulnerableVersions: '<=1.0.0',
    accepted: '2026-11-18',
    expires: '2026-12-18',
    reason: 'no fixed release',
  }

  it('accepts a 30-day entry', () => {
    expect(acceptanceProblems([ok])).toEqual([])
  })

  it('rejects an entry that stands longer than 30 days', () => {
    expect(acceptanceProblems([{ ...ok, expires: '2026-12-19' }])).toHaveLength(1)
  })

  it('rejects an entry that expires before it was accepted', () => {
    expect(acceptanceProblems([{ ...ok, expires: '2026-11-18' }])).toHaveLength(1)
  })

  it('rejects an empty reason and a malformed date', () => {
    expect(acceptanceProblems([{ ...ok, reason: ' ' }])).toHaveLength(1)
    expect(acceptanceProblems([{ ...ok, accepted: '18.11.2026' }])).toHaveLength(1)
  })

  it('the committed list is well-formed', () => {
    const list = JSON.parse(readFileSync(ACCEPTANCES_FILE, 'utf8')) as Acceptance[]
    expect(acceptanceProblems(list)).toEqual([])
  })
})

// The Version PR is judged like the release (0.59: it merged green with parse5
// GHSA-wp8c-jm64-5g84 on main, and the release stopped after the merge).
describe('auditMode', () => {
  it('gives the Version PR the strict, full-set check the release runs', () => {
    expect(RELEASE_PR_BRANCH).toBe('changeset-release/main')
    expect(auditMode('pull_request', 'changeset-release/main')).toBe('strict')
  })

  it('keeps an ordinary pull request introduced-only', () => {
    expect(auditMode('pull_request', 'fix/router-tabs')).toBe('introduced')
    expect(auditMode('pull_request', '')).toBe('introduced')
  })

  it('matches the branch exactly, not by prefix or case', () => {
    expect(auditMode('pull_request', 'changeset-release/main-2')).toBe('introduced')
    expect(auditMode('pull_request', 'changeset-release/MAIN')).toBe('introduced')
    expect(auditMode('pull_request', 'changeset-release/next')).toBe('introduced')
  })

  // `github.head_ref` is the bare branch name, so a fork can claim it. It then
  // gets the STRICTER check (strict ⊇ introduced), on a read-only job with no
  // secret: nothing is gained by claiming it.
  it('gives a fork that names its branch changeset-release/main the stricter check, nothing more', () => {
    expect(auditMode('pull_request', 'changeset-release/main')).toBe('strict')
  })

  it('stays introduced-only in a merge group (no head branch there)', () => {
    expect(auditMode('merge_group', '')).toBe('introduced')
  })

  it('is strict on push, schedule, dispatch and any unknown event (fail closed)', () => {
    for (const event of ['push', 'schedule', 'workflow_dispatch', 'pull_request_target', ''])
      {expect(auditMode(event, '')).toBe('strict')}
    expect(auditMode('push', 'changeset-release/main')).toBe('strict')
  })
})

const ROOT = resolve(__dirname, '../../../../..')
const SCRIPT = resolve(ROOT, 'scripts/audit-new-advisories.ts')

const workflow = (name: string): YamlMap => {
  const doc = parseWorkflowYaml(readFileSync(resolve(ROOT, '.github/workflows', name), 'utf8'))
  if (!isMap(doc) || !isMap(doc.jobs)) throw new Error(`${name}: no jobs`)
  return doc.jobs
}

const stepsOf = (job: YamlValue | undefined): YamlMap[] =>
  isMap(job) && Array.isArray(job.steps) ? job.steps.filter(isMap) : []

describe('the CLI mode switch the Release Build step reads', () => {
  const mode = (...args: string[]) =>
    spawnSync('bun', [SCRIPT, '--print-mode', ...args], { encoding: 'utf8' })

  it('prints the mode for the event and head branch it is given', () => {
    expect(mode('--event', 'pull_request', '--head-ref', 'changeset-release/main').stdout.trim()).toBe('strict')
    expect(mode('--event', 'pull_request', '--head-ref', 'feat/x').stdout.trim()).toBe('introduced')
    // A push has an empty head_ref; the empty argument must not shift the parse.
    expect(mode('--event', 'push', '--head-ref', '').stdout.trim()).toBe('strict')
  })

  it('refuses to guess without an event', () => {
    expect(mode('--head-ref', 'x').status).toBe(2)
  })
})

// One definition of the release's check: every strict call site runs the same
// command, so the Version PR, main and the release cannot drift apart.
describe('the strict invocation is the release\'s, at every call site', () => {
  const STRICT = 'bun scripts/audit-new-advisories.ts --level high'

  it('release.yml runs it, bare, in both publishing jobs', () => {
    const runs = Object.values(workflow('release.yml'))
      .flatMap(stepsOf)
      .filter((s) => s.name === 'Reject high-severity dependency advisories before publishing')
      .map((s) => s.run)
    expect(runs).toEqual([STRICT, STRICT])
  })

  const releaseBuild = workflow('ci.yml')['release-build']
  const step = stepsOf(releaseBuild).find((s) => s.name === 'Reject high-severity dependency advisories')
  const run = String(step?.run ?? '')

  it('ci.yml Release Build runs the same command in its strict branch, chosen by auditMode', () => {
    expect(run).toContain(
      'MODE=$(bun scripts/audit-new-advisories.ts --print-mode --event "$EVENT" --head-ref "$HEAD_REF")',
    )
    const elseAt = run.lastIndexOf('\nelse\n')
    expect(elseAt).toBeGreaterThan(0)
    expect(run.slice(elseAt).split('\n').map((l) => l.trim())).toContain(STRICT)
    // Only the computed `introduced` narrows to --base; anything else is strict.
    expect(run).toMatch(/if \[ "\$MODE" = "introduced" \]; then/)
  })

  it('takes the head branch through env, never interpolated into the script', () => {
    expect(isMap(step?.env) && step.env.HEAD_REF).toBe('${{ github.head_ref }}')
    expect(run).not.toContain('${{')
  })

  it('dependency-audit.yml feeds the tracking issue from the same command', () => {
    const steps = stepsOf(workflow('dependency-audit.yml')['tracking-issue'])
    expect(steps.some((s) => String(s.run ?? '').includes(`${STRICT} --json-out "$OUT"`))).toBe(true)
  })
})

// A skipped required check passes, so neither the code filter nor light PR CI
// may skip Release Build on the Version PR.
describe('Release Build always runs on the Version PR', () => {
  const job = workflow('ci.yml')['release-build']
  const cond = isMap(job) ? String(job.if) : ''
  const run = (headRef: string, code: string, light: string) =>
    evaluate(cond, {
      'needs.install.result': 'success',
      'needs.fast-gates.result': 'success',
      'needs.install.outputs.code': code,
      'needs.install.outputs.pr-light': light,
      'github.head_ref': headRef,
    })

  it('runs on the Version PR even when code=false or light mode is on', () => {
    expect(run(RELEASE_PR_BRANCH, 'false', 'true')).toBe(true)
    expect(run(RELEASE_PR_BRANCH, 'true', 'true')).toBe(true)
  })

  it('keeps the existing skips for every other PR', () => {
    expect(run('feat/x', 'false', 'false')).toBe(false)
    expect(run('feat/x', 'true', 'true')).toBe(false)
    expect(run('feat/x', 'true', 'false')).toBe(true)
    expect(run('', 'true', 'false')).toBe(true)
  })

  it('still needs Install and Fast Gates to have passed', () => {
    expect(
      evaluate(cond, {
        'needs.install.result': 'success',
        'needs.fast-gates.result': 'failure',
        'needs.install.outputs.code': 'true',
        'needs.install.outputs.pr-light': 'false',
        'github.head_ref': RELEASE_PR_BRANCH,
      }),
    ).toBe(false)
  })
})

