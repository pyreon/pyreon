// @vitest-environment node
// `.github/workflows/release-native.yml` runs only for a release, so what it promises is checked here: every platform
// package is built once and published once, no build job can publish, and one macOS target cannot take the other down.

import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluate, parseWorkflowYaml } from '../../../../../scripts/workflow-yaml'

// `parseWorkflowYaml` gives every scalar as text.
interface Step {
  id?: string
  name?: string
  uses?: string
  run?: string
  if?: string
  with?: Record<string, string>
  env?: Record<string, string>
  'timeout-minutes'?: string
}

interface Job {
  if?: string
  needs?: string
  permissions?: Record<string, string>
  strategy?: { 'fail-fast'?: string; matrix: { include: Record<string, string>[] } }
  'runs-on': string
  'timeout-minutes': string
  steps: Step[]
}

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../..')

const workflow = parseWorkflowYaml(readFileSync(join(ROOT, '.github/workflows/release-native.yml'), 'utf8')) as unknown as {
  permissions: Record<string, string>
  concurrency: Record<string, string>
  jobs: Record<string, Job>
}

const { jobs } = workflow

const compiler = JSON.parse(readFileSync(join(ROOT, 'packages/core/compiler/package.json'), 'utf8')) as {
  optionalDependencies: Record<string, string>
}

const platforms = Object.keys(compiler.optionalDependencies)
  .filter((name) => name.startsWith('@pyreon/compiler-'))
  .map((name) => name.replace('@pyreon/compiler-', ''))
  .sort()

/** The platform package that holds the binary of each Rust target. An npm version cannot be replaced, so the pairs are fixed here. */
const PACKAGE_OF: Record<string, string> = {
  'x86_64-unknown-linux-gnu': 'linux-x64-gnu',
  'aarch64-unknown-linux-gnu': 'linux-arm64-gnu',
  'x86_64-unknown-linux-musl': 'linux-x64-musl',
  'aarch64-unknown-linux-musl': 'linux-arm64-musl',
  'x86_64-pc-windows-msvc': 'win32-x64-msvc',
  'aarch64-apple-darwin': 'darwin-arm64',
  'x86_64-apple-darwin': 'darwin-x64',
}

/** `text` once for each entry of the job's matrix, with the `matrix.*` values filled in. */
function each(job: Job, text: string): string[] {
  return (job.strategy?.matrix.include ?? [{}]).map((entry) =>
    text.replace(/\$\{\{\s*matrix\.(\w+)\s*\}\}/g, (_, key: string) => entry[key] ?? ''),
  )
}

/** What each step that uses `action` is given, over all jobs and matrix entries. */
function inputsOf(action: string): { name: string; path: string }[] {
  return Object.values(jobs).flatMap((job) =>
    job.steps
      .filter((s) => s.uses?.startsWith(action))
      .flatMap((s) => {
        const paths = each(job, s.with?.path ?? '')

        return each(job, s.with?.name ?? '').map((name, i) => ({ name, path: paths[i]! }))
      }),
  )
}

const mayPublish = (job: Job): boolean => job.permissions?.['id-token'] === 'write'
const publishes = (job: Job): boolean => job.steps.some((s) => /\bpublish --provenance\b/.test(s.run ?? ''))

describe('release-native.yml', () => {
  it('has a target for each platform package of the compiler', () => {
    expect(platforms.length).toBeGreaterThan(0)
    expect(Object.values(PACKAGE_OF).sort()).toEqual(platforms)
  })

  it('publishes each package once, with the binary of its own target', () => {
    const downloads = inputsOf('actions/download-artifact')
    expect(downloads).toHaveLength(platforms.length)
    expect(Object.fromEntries(downloads.map(({ name, path }) => [name, path]))).toEqual(
      Object.fromEntries(
        Object.entries(PACKAGE_OF).map(([target, name]) => [`pyreon-compiler-${target}`, `packages/core/compiler/npm/${name}`]),
      ),
    )
  })

  it('uploads each binary once, under the name of its target', () => {
    const uploads = inputsOf('actions/upload-artifact')
    expect(uploads.map(({ name }) => name).sort()).toEqual(
      Object.keys(PACKAGE_OF)
        .map((target) => `pyreon-compiler-${target}`)
        .sort(),
    )
    for (const { name, path } of uploads) expect(path).toBe(`packages/core/compiler/native/${name}.node`)
  })

  it('gives the publishing token to no job that builds', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    for (const [name, job] of Object.entries(jobs)) expect(mayPublish(job), name).toBe(publishes(job))
  })

  it('runs no toolchain in a job that publishes', () => {
    for (const job of Object.values(jobs).filter(publishes)) {
      for (const { uses, run } of job.steps) {
        if (uses) expect(uses).toMatch(/^(actions\/(checkout|setup-node|download-artifact)|oven-sh\/setup-bun)@/)
        expect(run ?? '').not.toMatch(/\bcargo\b/)
      }
    }
  })

  it('lets a run and the other targets finish when one fails or a second run starts', () => {
    expect(workflow.concurrency['cancel-in-progress']).toBe('false')
    for (const [name, job] of Object.entries(jobs)) if (job.strategy) expect(job.strategy['fail-fast'], name).toBe('false')
  })

  it('asks for one macOS runner', () => {
    const runners = Object.values(jobs).flatMap((job) => each(job, job['runs-on']))
    expect(runners.filter((r) => r.startsWith('macos'))).toHaveLength(1)
  })
})

describe('release-native.yml — the two publish jobs', () => {
  const PAIRS = [
    ['publish', 'build'],
    ['publish-macos', 'build-macos'],
  ] as const

  /** Whether the job runs after a build job with `result`, in a run that nobody cancelled. */
  function runs(name: string, build: string, result: string, event: Record<string, string>): unknown {
    const condition = jobs[name]!.if!
    expect(condition).toContain('!cancelled() &&')

    return evaluate(condition.replace('!cancelled()', 'true'), { [`needs.${build}.result`]: result, ...event }, true)
  }

  const tag = { 'github.event_name': 'push' }
  const byHand = (publish: string) => ({ 'github.event_name': 'workflow_dispatch', 'github.event.inputs.publish': publish })

  it('are the only ones, and each waits for its own builds alone', () => {
    expect(Object.keys(jobs).filter((name) => publishes(jobs[name]!))).toEqual(PAIRS.map(([name]) => name))
    for (const [name, build] of PAIRS) expect(jobs[name]!.needs).toBe(build)
  })

  it('run the same steps', () => {
    const plain = (job: Job) =>
      job.steps.map((s) => (s.run === undefined ? s : { ...s, run: s.run.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').trim() }))
    expect(plain(jobs['publish-macos']!)).toEqual(plain(jobs.publish!))
  })

  it.each(PAIRS)('%s publishes what was built, for a tag and by hand with publish on', (name, build) => {
    for (const event of [tag, byHand('true')]) {
      expect(runs(name, build, 'success', event)).toBe(true)
      expect(runs(name, build, 'failure', event)).toBe(true)
    }
  })

  it.each(PAIRS)('%s does not run without a machine for the build, nor by hand with publish off', (name, build) => {
    for (const result of ['abandoned', 'cancelled', 'skipped']) expect(runs(name, build, result, tag)).toBe(false)
    expect(runs(name, build, 'success', byHand('false'))).toBe(false)
  })

  // `actions/checkout` has the ref of the build job, so what is compared here is what was built.
  describe('publish from the tag of the version only', () => {
    const HEAD = 'a'.repeat(40)
    const OTHER = 'b'.repeat(40)
    const steps = jobs.publish!.steps
    const at = steps.findIndex((s) => s.name === 'Refuse anything but the tag of the version')

    /** Runs the step in a checkout of version 1.2.3 at `HEAD`; `origin` is what `git ls-remote` prints for the tag, or nothing when it fails. */
    function answer(ref: string, origin: string | undefined): string {
      const dir = mkdtempSync(join(tmpdir(), 'pyreon-release-ref-'))
      try {
        const write = (file: string, text: string): void => {
          mkdirSync(dirname(join(dir, file)), { recursive: true })
          writeFileSync(join(dir, file), text)
          if (file.startsWith('bin/')) chmodSync(join(dir, file), 0o755)
        }
        write('packages/core/compiler/npm/linux-x64-gnu/package.json', '{ "version": "1.2.3" }')
        if (origin !== undefined) write('origin', origin)
        write('bin/git', `#!/bin/sh\ncase "$*" in 'rev-parse HEAD') echo ${HEAD};; 'ls-remote origin refs/tags/v1.2.3 refs/tags/v1.2.3^{}') cat origin;; *) exit 9;; esac\n`)
        const script = each(jobs.publish!, steps[at]!.run!)[0]!
        const r = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, REF: ref } })

        return r.status === 0 ? 'publishes' : r.stdout.trim()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
    function refuses(ref: string, origin: string): boolean {
      const said = answer(ref, origin)
      if (said !== 'publishes') expect(said).toMatch(/^::error title=Nothing is published::.* is not the tag v1\.2\.3\./)

      return said !== 'publishes'
    }
    const tagOn = (commit: string) => `${commit}\trefs/tags/v1.2.3\n`

    it('before anything else, and with the ref that was checked out', () => {
      expect(at).toBe(1)
      expect(steps[0]!.with!.ref).toBe('${{ inputs.ref || github.ref }}')
      expect(steps[at]!.env).toEqual({ REF: '${{ inputs.ref || github.ref }}' })
      expect(steps[at]!.if).toBeUndefined()
    })

    it.each(['refs/tags/v1.2.3', 'v1.2.3'])('lets %s through, plain or annotated', (ref) => {
      expect(refuses(ref, tagOn(HEAD))).toBe(false)
      expect(refuses(ref, `${tagOn(OTHER)}${HEAD}\trefs/tags/v1.2.3^{}\n`)).toBe(false)
    })

    it.each(['main', 'changeset-release/main', 'refs/tags/v1.2.2', HEAD])('refuses %s, also when it is the tagged commit', (ref) => {
      expect(refuses(ref, tagOn(HEAD))).toBe(true)
    })

    it('refuses a tag that origin does not have, or has on another commit', () => {
      expect(refuses('v1.2.3', '')).toBe(true)
      expect(refuses('v1.2.3', tagOn(OTHER))).toBe(true)
    })

    it('says so when GitHub does not answer, and publishes nothing', () => {
      expect(answer('v1.2.3', undefined)).toMatch(/^::error title=GitHub gave no answer::[^\n]*nothing is published/)
    })
  })

  it('end green for a version that is already on npm', () => {
    for (const [name] of PAIRS) {
      const publish = jobs[name]!.steps.find((s) => s.run?.includes('publish --provenance'))!.run!
      const before = publish.slice(0, publish.indexOf('publish --provenance'))
      expect(before, name).toMatch(/view "\$NAME@\$VERSION" version[^\n]*= "\$VERSION" \]; then\n[^\n]*\n\s*exit 0/)
    }
  })
})

describe('release-native.yml — the two macOS targets', () => {
  const steps = jobs['build-macos']?.steps ?? []
  const stage = steps.find((s) => s.name === 'Stage artifacts')?.run ?? 'exit 99'
  const ARM = 'aarch64-apple-darwin'
  const INTEL = 'x86_64-apple-darwin'
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-release-native-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** Runs the step's own script, in the shell GitHub runs it in, over binaries of the given sizes. */
  function run(sizes: Record<string, number>): { status: number | null; staged: string[]; out: string } {
    for (const [target, size] of Object.entries(sizes)) {
      const file = join(dir, `target/${target}/release/libpyreon_compiler_native.dylib`)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, Buffer.alloc(size))
    }
    const r = spawnSync('bash', ['-e', '-c', stage], { cwd: dir, encoding: 'utf8' })

    return { status: r.status, staged: readdirSync(dir).filter((f) => f.endsWith('.node')).sort(), out: r.stdout }
  }

  it('stages both', () => {
    expect(run({ [ARM]: 200_000, [INTEL]: 200_000 })).toMatchObject({
      status: 0,
      staged: [`pyreon-compiler-${ARM}.node`, `pyreon-compiler-${INTEL}.node`],
    })
  })

  it.each([
    [ARM, INTEL],
    [INTEL, ARM],
  ])('stages the other one and fails when %s was not built', (missing, built) => {
    const r = run({ [built]: 200_000 })
    expect(r).toMatchObject({ status: 1, staged: [`pyreon-compiler-${built}.node`] })
    expect(r.out).toContain(`::error::Expected built binary at target/${missing}/`)
  })

  it('stages the other one and fails when a binary is too small', () => {
    const r = run({ [ARM]: 10, [INTEL]: 200_000 })
    expect(r).toMatchObject({ status: 1, staged: [`pyreon-compiler-${INTEL}.node`] })
    expect(r.out).toContain(`::error::Binary for ${ARM} too small (10 bytes)`)
  })

  it('lets a re-run replace the binary it uploaded before', () => {
    const uploads = steps.filter((s) => s.uses?.startsWith('actions/upload-artifact'))
    expect(uploads.map((s) => s.with?.overwrite)).toEqual(['true', 'true'])
  })

  it('goes on after a failed build, and only when the toolchain is there', () => {
    expect(steps.filter((s) => s.id === 'toolchain').map((s) => s.uses)).toEqual([expect.stringContaining('dtolnay/rust-toolchain@')])
    const later = steps.slice(steps.findIndex((s) => s.name === `Build (${ARM})`) + 1)
    expect(later.map((s) => s.name)).toEqual([
      `Build (${INTEL})`,
      'Stage artifacts',
      `Upload artifact (${ARM})`,
      `Upload artifact (${INTEL})`,
    ])
    for (const step of later) expect(step.if, step.name).toBe("${{ !cancelled() && steps.toolchain.outcome == 'success' }}")
  })

  it('stops a build that hangs before the job reaches its own limit', () => {
    const limits = steps.filter((s) => s.name?.startsWith('Build (')).map((s) => Number(s['timeout-minutes'] ?? Infinity))
    expect(limits).toHaveLength(2)
    expect(limits.reduce((sum, limit) => sum + limit, 0)).toBeLessThan(Number(jobs['build-macos']!['timeout-minutes']))
  })
})
