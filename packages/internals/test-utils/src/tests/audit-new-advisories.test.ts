// The PR dependency-advisory gate.
//
// A bare `bun audit --audit-level=high` in a required PR check reds EVERY open
// PR the moment an advisory is published against a dependency already on main
// — PRs that touch nothing but docs included. In 2026-10/11 that froze merges
// for four days. The gate now blocks only what a PR introduces.

import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ACCEPTANCES_FILE,
  type Acceptance,
  type Advisory,
  acceptanceProblems,
  annotation,
  applyAcceptances,
  atLeast,
  AuditDidNotRun,
  auditDir,
  auditMode,
  type AuditRun,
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

  it('reads an empty object, and an empty list, as no advisories', () => {
    expect(parseAudit('{}')).toEqual([])
    expect(parseAudit('{"parse5":[]}')).toEqual([])
  })

  it('throws when the top level is not an object, or a package has no list', () => {
    for (const json of ['[]', 'null', '"x"', '1', '{"parse5":{"items":[]}}', '{"parse5":["x"]}'])
      {expect(() => parseAudit(json), json).toThrow()}
  })

  it('throws on empty or non-JSON output', () => {
    expect(() => parseAudit('')).toThrow()
    expect(() => parseAudit('error: registry unreachable')).toThrow()
  })
})

// bun exits 1 both for a finding and for a failure, and prints whatever JSON
// the registry sent. Each row is what bun 1.4 printed for that registry answer.
// The first five read as clean (exit 0, tracking issue closed) until 2026-12-22.
const REGISTRY = 'http://127.0.0.1:9'
const INVALID = `error: invalid audit response from ${REGISTRY}: not a list of advisories\n`
const POST = `error: POST ${REGISTRY}/-/npm/v1/security/advisories/bulk -`
const hit = { id: 1, severity: 'high', title: 't', url: 'u', vulnerable_versions: '<8.1.1' }

describe('readAuditOutput — the audit ran', () => {
  const read = (run: Partial<AuditRun>) => readAuditOutput({ stdout: '', stderr: '', status: 0, ...run }, 'here')

  it('reads a clean audit (`{}`, exit 0) as no advisories', () => {
    expect(read({ stdout: '{}\n' })).toEqual([])
  })

  it('reads advisories whatever the exit code', () => {
    const stdout = JSON.stringify({ parse5: [hit] })
    expect(read({ stdout, status: 1 }).map((a) => a.pkg)).toEqual(['parse5'])
    expect(read({ stdout, status: 0 }).map((a) => a.pkg)).toEqual(['parse5'])
  })

  it('a warning about something else changes nothing', () => {
    expect(read({ stdout: '{}\n', stderr: 'warn: something else\n' })).toEqual([])
  })
})

describe('readAuditOutput — the audit did not run', () => {
  const failure = (run: Partial<AuditRun>): AuditDidNotRun => {
    try {
      readAuditOutput({ stdout: '', stderr: '', status: 1, ...run }, 'here')
    } catch (err) {
      expect(err).toBeInstanceOf(AuditDidNotRun)
      return err as AuditDidNotRun
    }
    throw new Error('read as a verdict')
  }

  it.each([
    ['an error object', '{"error":"service degraded"}'],
    ['an empty list', '[]'],
    ['advisories nested under a key', JSON.stringify({ advisories: { 1: { ...hit, severity: 'critical' } } })],
    ['a package whose value holds the list', JSON.stringify({ parse5: { items: [hit] } })],
    ['an empty object with a failed exit', '{}'],
    ['null', 'null'],
    ['a list of something else', '{"parse5":["x"]}'],
    ['an entry without a severity', '{"parse5":[{"id":1}]}'],
    ['a good entry next to a value that is no list', JSON.stringify({ parse5: [hit], error: 'degraded' })],
  ])('valid JSON, wrong shape: %s', (_, stdout) => {
    expect(failure({ stdout, stderr: INVALID }).outage).toBe(true)
    // The shape alone decides, also when bun says nothing about it.
    failure({ stdout })
  })

  it.each([
    ['refused', `${POST} ConnectionRefused\n`],
    ['a 503', `${POST} 503\n`],
    ['a 429', `${POST} 429\n`],
    ['a 408', `${POST} 408\n`],
    ['an empty body, or a 204', `error: empty audit response from ${REGISTRY}\n`],
    ['a body that is not JSON', `error: ${REGISTRY} returned a non-JSON audit response\n`],
  ])('no output, the service is at fault: %s', (_, stderr) => {
    const err = failure({ stderr })
    expect(err.message).toContain('printed nothing')
    expect(err.message).toContain(stderr.trim())
    expect(err.outage).toBe(true)
  })

  it.each([
    ['no lockfile', "error: missing lockfile, nothing to audit\nnote: run 'bun install' first\n"],
    ['a broken lockfile', 'error: failed to parse lockfile: ParserError\n'],
    ['a refused credential', `${POST} 401\n`],
    ['no reason given', ''],
  ])('no output, re-running does not help: %s', (_, stderr) => {
    expect(failure({ stderr }).outage).toBe(false)
  })

  // The second value: can the same commit pass later?
  it.each([
    ['500', true],
    ['408', true],
    ['429', true],
    ['ConnectionRefused', true],
    ['non-JSON response', true],
    ['not a list of advisories', true],
    ['empty response', true],
    ['401', false],
    ['404', false],
  ])('bun left out a scoped registry (%s) and exited 0', (reason, outage) => {
    const stderr = `warn: ${REGISTRY} did not answer the audit request (${reason}); skipped @priv/x\n`
    expect(failure({ stdout: '{}\n', stderr, status: 0 }).outage).toBe(outage)
    expect(failure({ stdout: JSON.stringify({ parse5: [hit] }), stderr }).message).toContain('@priv/x')
  })

  it('a silent registry is an outage; a kill or an unreadable output is not', () => {
    expect(failure({ status: null, errorCode: 'ETIMEDOUT' })).toMatchObject({
      outage: true,
      message: expect.stringContaining('gave no answer within 60 s'),
    })
    expect(failure({ status: null }).outage).toBe(false)
    // Truncated output may still parse, or name only some of the advisories.
    const stdout = JSON.stringify({ parse5: [hit] })
    expect(failure({ status: null, errorCode: 'ENOBUFS', stdout }).message).toContain('ENOBUFS')
  })
})

describe('auditDir', () => {
  const outage: AuditRun = { stdout: '', stderr: `${POST} 503\n`, status: 1 }
  const clean: AuditRun = { stdout: '{}', stderr: '', status: 0 }

  const drive = (...runs: AuditRun[]) => {
    const waits: number[] = []
    let calls = 0
    const go = () =>
      auditDir(
        'here',
        () => runs[calls++]!,
        (ms) => waits.push(ms),
      )

    return { go, waits, calls: () => calls }
  }

  it('asks again after an outage, and reads the third answer', () => {
    const d = drive(outage, outage, clean)
    expect(d.go()).toEqual([])
    expect(d.waits).toEqual([5000, 15_000])
  })

  it('gives up after the third outage', () => {
    const d = drive(outage, outage, outage, clean)
    expect(d.go).toThrow(AuditDidNotRun)
    expect(d.calls()).toBe(3)
  })

  it('does not retry a failure a re-run cannot clear', () => {
    const d = drive({ stdout: '', stderr: 'error: failed to parse lockfile: ParserError', status: 1 }, clean)
    expect(d.go).toThrow(AuditDidNotRun)
    expect(d.calls()).toBe(1)
  })
})

describe('annotation', () => {
  it('keeps registry text on one line, so it cannot start a workflow command', () => {
    expect(annotation('error', 'a 100%\r\n::stop-commands::x')).toBe('::error::a 100%25%0D%0A::stop-commands::x')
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

// The whole path: the real `bun audit` against a local registry, then the gate.
describe('the gate against a registry that answers wrongly', () => {
  const ANSWERS: Record<string, [status: number, body: string]> = {
    clean: [200, '{}'],
    hit: [200, JSON.stringify({ parse5: [{ ...hit, url: 'https://github.com/advisories/GHSA-wp8c-jm64-5g84' }] })],
    error: [200, '{"error":"service degraded"}'],
    list: [200, '[]'],
    nested: [200, JSON.stringify({ advisories: { 1: { ...hit, severity: 'critical' } } })],
    items: [200, JSON.stringify({ parse5: { items: [{ ...hit, severity: 'critical' }] } })],
    empty: [200, ''],
    down: [503, '{}'],
  }

  const SERVER = `
    const answers = JSON.parse(process.argv[1])
    const server = require('node:http').createServer((req, res) => {
      const [status, body] = answers[req.url.split('/')[1]]
      req.resume().on('end', () => res.writeHead(status, { 'content-type': 'application/json' }).end(body))
    })
    server.listen(0, '127.0.0.1', () => console.log(server.address().port))`

  interface Verdict {
    code: number | null
    out: string
    wroteSet: boolean
  }

  let dir = ''
  let server: ChildProcess | undefined
  const verdicts: Record<string, Verdict> = {}

  /** A directory with a lockfile of `packages`, and an optional `bunfig.toml`. */
  const project = (name: string, packages: string[], bunfig?: string): string => {
    const at = join(dir, name)
    mkdirSync(at)
    const dependencies = Object.fromEntries(packages.map((p) => [p, '7.3.0']))
    writeFileSync(join(at, 'package.json'), JSON.stringify({ name: 'a', private: true, dependencies }))
    writeFileSync(
      join(at, 'bun.lock'),
      JSON.stringify({
        lockfileVersion: 1,
        workspaces: { '': { name: 'a', dependencies } },
        packages: Object.fromEntries(packages.map((p) => [p, [`${p}@7.3.0`, '', {}, 'sha512-AAAA']])),
      }),
    )
    if (bunfig !== undefined) writeFileSync(join(at, 'bunfig.toml'), bunfig)

    return at
  }

  /** Commit the lockfile, so `--base HEAD` reads it. */
  const commit = (at: string): string => {
    const git = (...args: string[]) => {
      const r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: at })
      if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`)
    }
    git('init', '-q')
    git('add', 'bun.lock')
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'base')

    return at
  }

  const gate = (port: string, answer: string, name = answer, cwd = join(dir, 'plain'), base?: string): Promise<void> =>
    new Promise((done) => {
      const set = join(dir, `${name}.json`)
      const env: NodeJS.ProcessEnv = { ...process.env, BUN_CONFIG_REGISTRY: `http://127.0.0.1:${port}/${answer}/` }
      delete env.GITHUB_STEP_SUMMARY
      const mode = base === undefined ? ['--json-out', set] : ['--base', base]
      const child = spawn('bun', [SCRIPT, '--level', 'high', ...mode], { cwd, env })
      let out = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (out += d))
      child.on('close', (code) => {
        let wroteSet = true
        try {
          readFileSync(set)
        } catch {
          wroteSet = false
        }
        verdicts[name] = { code, out, wroteSet }
        done()
      })
    })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-audit-gate-'))
    project('plain', ['parse5'])
    const child = spawn('node', ['-e', SERVER, JSON.stringify(ANSWERS)])
    server = child
    const port = await new Promise<string>((ready) => child.stdout.once('data', (d) => ready(String(d).trim())))
    // Together: an outage row waits 20 s for its retries.
    const same = commit(project('same', ['parse5']))
    const changed = commit(project('changed', ['joi']))
    writeFileSync(join(changed, 'bun.lock'), readFileSync(join(same, 'bun.lock')))
    const scoped = project('scoped', ['parse5', '@priv/x'], `[install.scopes]\n"@priv" = "http://127.0.0.1:${port}/down/"\n`)
    await Promise.all([
      ...Object.keys(ANSWERS).map((answer) => gate(port, answer)),
      gate(port, 'down', 'same', same, 'HEAD'),
      gate(port, 'down', 'changed', changed, 'HEAD'),
      gate(port, 'clean', 'scoped', scoped),
    ])
  }, 90_000)

  afterAll(() => {
    server?.kill()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('passes a clean answer and hands on the empty set', () => {
    expect(verdicts.clean).toMatchObject({ code: 0, wroteSet: true })
  })

  it('fails on an advisory and hands on the set', () => {
    expect(verdicts.hit).toMatchObject({ code: 1, wroteSet: true })
    expect(verdicts.hit?.out).toContain('::error::high parse5')
    expect(verdicts.hit?.out).not.toContain('outage')
  })

  it('a pull request with the lockfile of its base passes while the service is down', () => {
    expect(verdicts.same).toMatchObject({ code: 0 })
    expect(verdicts.same?.out).toContain('introduces no advisory')
    expect(verdicts.same?.out).not.toContain('advisory service')
  })

  it('a pull request that changes the lockfile fails while the service is down', () => {
    expect(verdicts.changed).toMatchObject({ code: 1 })
    expect(verdicts.changed?.out).toContain('an outage')
  })

  it.each(['error', 'list', 'nested', 'items', 'empty', 'down', 'scoped'])(
    'fails on `%s`, calls it an outage, and hands on no set, so the tracking issue is left alone',
    (answer) => {
      expect(verdicts[answer]).toMatchObject({ code: 1, wroteSet: false })
      expect(verdicts[answer]?.out).toMatch(/^::error::The npm advisory service is not answering properly \(an outage/m)
      expect(verdicts[answer]?.out).toContain('Re-run this job later')
    },
  )
})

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

  // `resume-publish` runs it too, and decides on its verdict (`release-order.test.ts`).
  it('release.yml runs it, bare, in both jobs that publish their own commit', () => {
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

