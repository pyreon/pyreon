// @vitest-environment node
// Nothing of a version is on npm before its platform packages are (why: scripts/platform-packages.ts). `release.ts` holds
// the order, `publish.ts` refuses on its own, and the workflows start one another so that nobody waits for ever.

import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { platformPackages } from '../../../../../scripts/platform-packages'
import { CACHE_MS, release, WAIT_MS, type ReleaseSteps } from '../../../../../scripts/release'
import { evaluate, parseWorkflowYaml } from '../../../../../scripts/workflow-yaml'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../..')
const LINUX = '@pyreon/compiler-linux-x64-gnu'

// Nearly every test starts processes, and git, bun and a shell in turn take seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

describe('release', () => {
  /** Runs a release over the given facts; returns its exit code and the steps with an effect, in order. */
  async function run(facts: { newest?: string | null; missing?: string[]; tagged?: string | null; head?: string; onMain?: boolean; late?: string[]; build?: number; publish?: number }) {
    const done: string[] = []
    const steps: ReleaseSteps = {
      newest: async () => (facts.newest === undefined ? '1.2.2' : facts.newest),
      missing: async () => facts.missing ?? [],
      taggedCommit: () => facts.tagged ?? null,
      head: () => facts.head ?? 'version-commit',
      onMain: () => facts.onMain ?? true,
      tag: async (commit) => void done.push(`tag ${commit}`),
      startPlatformBuild: async () => void done.push('start platform build'),
      build: () => (done.push('build'), facts.build ?? 0),
      waitFor: async (packages) => (done.push(`wait for ${packages.length}`), facts.late ?? []),
      letCachesExpire: async () => void done.push('let caches expire'),
      publish: () => (done.push('publish'), facts.publish ?? 0),
    }

    return { code: await release('1.2.3', steps), done }
  }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('tags, starts the platform packages, waits for them, and publishes last', async () => {
    expect(await run({ missing: [LINUX, '@pyreon/compiler-darwin-x64'] })).toEqual({
      code: 0,
      done: ['tag version-commit', 'start platform build', 'build', 'wait for 2', 'let caches expire', 'publish'],
    })
  })

  it('publishes nothing while a platform package is missing, and names it', async () => {
    expect(await run({ missing: [LINUX], late: [LINUX] })).toEqual({
      code: 1,
      done: ['tag version-commit', 'start platform build', 'build', 'wait for 1'],
    })
    expect(vi.mocked(console.error).mock.calls.join()).toContain(LINUX)
  })

  it('starts nothing when npm has them all, and still tags what it publishes', async () => {
    expect(await run({ tagged: 'version-commit' })).toEqual({ code: 0, done: ['build', 'publish'] })
    expect(await run({})).toEqual({ code: 0, done: ['tag version-commit', 'build', 'publish'] })
  })

  it('neither tags nor builds a commit that is not on main', async () => {
    expect(await run({ missing: [LINUX], onMain: false })).toEqual({ code: 1, done: [] })
    expect((await run({ missing: [LINUX], onMain: false, tagged: 'version-commit' })).code).toBe(0)
  })

  it('leaves an existing tag where it is', async () => {
    expect((await run({ missing: [LINUX], tagged: 'version-commit' })).done).not.toContain('tag version-commit')
  })

  it('leaves a version to its tag when the checkout has gone on', async () => {
    expect(await run({ missing: [LINUX], tagged: 'version-commit', head: 'later' })).toEqual({ code: 0, done: ['start platform build'] })
    expect(await run({ tagged: 'version-commit', head: 'later' })).toEqual({ code: 0, done: [] })
  })

  it('releases a version without a tag from the checkout, whatever commit that is', async () => {
    expect(await run({ missing: [LINUX], head: 'the-fix' })).toEqual({
      code: 0,
      done: ['tag the-fix', 'start platform build', 'build', 'wait for 1', 'let caches expire', 'publish'],
    })
  })

  it('does nothing when npm has a newer version', async () => {
    expect(await run({ newest: '1.3.0', missing: [LINUX] })).toEqual({ code: 1, done: [] })
    expect(await run({ newest: '1.2.10', tagged: 'version-commit' })).toEqual({ code: 1, done: [] })
    expect(vi.mocked(console.error).mock.calls.join()).toContain('npm already has 1.2.10')
  })

  it.each(['1.2.3', '1.2.3-rc.4', null])('goes on when the newest version on npm is %s', async (newest) => {
    expect(await run({ newest, tagged: 'version-commit' })).toEqual({ code: 0, done: ['build', 'publish'] })
  })

  it('ends with the code of a failed build or publish', async () => {
    expect(await run({ tagged: 'version-commit', build: 3 })).toEqual({ code: 3, done: ['build'] })
    expect((await run({ publish: 4 })).code).toBe(4)
  })
})

/** A directory for a script to run in. A file under `bin/` is executable, for `PATH`. */
function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-release-'))
  const write = (file: string, content: unknown): void => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), typeof content === 'string' ? content : JSON.stringify(content))
    if (file.startsWith('bin/')) chmodSync(join(dir, file), 0o755)
  }
  const lines = (file: string): string[] => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim().split('\n') : [])

  return { dir, write, lines, path: `${join(dir, 'bin')}:${process.env.PATH}`, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

function copyScripts(dir: string): void {
  const scripts = join(ROOT, 'scripts')
  for (const file of readdirSync(scripts)) if (file.endsWith('.ts')) cpSync(join(scripts, file), join(dir, 'scripts', file))
}

// The whole script against a real git origin. npm, `gh`, the build and the publish are stand-ins, and time is virtual.
describe('release.ts', () => {
  const TAG = 'refs/tags/v1.2.3'
  const START = 'workflow run release-native.yml --ref v1.2.3 -f ref=v1.2.3 -f publish=true'
  let at: ReturnType<typeof workspace>
  let bun: string

  beforeEach(() => {
    bun = spawnSync('sh', ['-c', 'command -v bun'], { encoding: 'utf8' }).stdout.trim()
    at = workspace()
    copyScripts(at.dir)
    at.write('.changeset/config.json', {})
    at.write('packages/core/core/package.json', { name: '@pyreon/core', version: '1.2.3' })
    at.write('packages/core/compiler/package.json', { name: '@pyreon/compiler', version: '1.2.3', optionalDependencies: { [LINUX]: 'workspace:*' } })
    at.write('bin/bun', `#!/bin/sh\necho "$*" >> "${at.dir}/ran.txt"\n`)
    git('init', '-q', '-b', 'main')
    git('init', '-q', '--bare', 'origin.git')
    git('remote', 'add', 'origin', join(at.dir, 'origin.git'))
    commit('version')
    git('push', '-q', 'origin', 'main')
  })
  afterEach(() => at.remove())

  // Not the git state of the hook that may run this test, nor the user's settings.
  const env = (): NodeJS.ProcessEnv => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
    const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
    return { ...clean, ...who, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: at.path }
  }

  function git(...args: string[]): string {
    const r = spawnSync('git', args, { cwd: at.dir, encoding: 'utf8', env: env() })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const commit = (message: string): void => void git('commit', '-q', '--allow-empty', '-m', message)

  /**
   * `there` is the look at npm that finds the platform package, counted from 1. `newest` is what npm has of the package
   * that is ahead. `runs` are the answers to "is there a
   * release-native.yml run", the last one repeated.
   */
  function start(facts: { there?: number; newest?: [pkg: string, version: string]; runs?: ('none' | 'one' | 'no answer')[] }) {
    at.write(
      'preload.ts',
      `let looks = 0
      globalThis.fetch = (async (url: string) => {
        if (url.endsWith('.tgz')) return new Response(null)
        const pkg = /\\/(@pyreon\\/[^/]+)\\/latest$/.exec(url)?.[1]
        if (pkg) return Response.json({ version: (${JSON.stringify(Object.fromEntries([facts.newest ?? []]))} as Record<string, string>)[pkg] ?? '1.2.2' })
        return Response.json({ versions: ++looks >= ${facts.there ?? 1e9} ? { '1.2.3': {} } : {} })
      }) as never
      const real = globalThis.setTimeout
      let now = 0
      let timers: { due: number; run: () => void }[] = []
      const next = () => {
        timers.sort((a, b) => a.due - b.due)
        const timer = timers.shift()
        if (timer) (now = timer.due), timer.run()
      }
      globalThis.setTimeout = ((run: () => void, ms = 0) => {
        const timer = { due: now + ms, run }
        timers.push(timer)
        real(next, 1)
        return timer
      }) as never
      globalThis.clearTimeout = ((timer: unknown) => void (timers = timers.filter((t) => t !== timer))) as never
      process.on('exit', () => console.log('took ' + now + ' ms'))`,
    )
    at.write('runs', (facts.runs ?? ['none']).join('\n'))
    at.write(
      'bin/gh',
      `#!/bin/sh
      if [ "$1 $2" != 'run list' ]; then echo "$*" >> gh.txt; exit 0; fi
      n=$(($(cat looked 2>/dev/null || echo 0) + 1)); echo $n > looked
      answer=$(sed -n "\${n}p" runs); [ -n "$answer" ] || answer=$(tail -n 1 runs)
      case $answer in none) echo '[]';; one) echo '[{"databaseId":1}]';; *) echo 'HTTP 502' >&2; exit 1;; esac\n`,
    )
    const r = spawnSync(bun, ['--preload', './preload.ts', 'scripts/release.ts'], { cwd: at.dir, encoding: 'utf8', timeout: 30_000, env: env() })

    return {
      code: r.status,
      out: r.stdout + r.stderr,
      ran: at.lines('ran.txt').map((line) => /build-batched|publish/.exec(line)?.[0]),
      gh: at.lines('gh.txt'),
      tag: git('ls-remote', 'origin', TAG).split('\t')[0],
      took: Number(/took (\d+) ms/.exec(r.stdout)?.[1]),
    }
  }

  it('tags its commit, starts the platform build with publishing on, and publishes when npm has the packages', () => {
    const r = start({ there: 5 })
    expect(r, r.out).toMatchObject({ code: 0, ran: ['build-batched', 'publish'], gh: [START], tag: git('rev-parse', 'HEAD') })
  })

  it('gives the caches of npm time after the last platform package, and only then', () => {
    expect(start({ there: 5 }).took).toBeGreaterThanOrEqual(CACHE_MS)
    git('push', '-q', 'origin', `:${TAG}`)
    expect(start({ there: 1 }).took).toBeLessThan(CACHE_MS)
  })

  it.each(['@pyreon/reactivity', '@pyreon/core', '@pyreon/zero'])('neither tags nor publishes when npm has a newer %s', (pkg) => {
    const r = start({ there: 1, newest: [pkg, '1.10.0'] })
    expect(r, r.out).toMatchObject({ code: 1, ran: [], gh: [], tag: '' })
    expect(r.out).toContain('npm already has 1.10.0')
  })

  it('publishes nothing when the packages do not come', () => {
    const r = start({})
    expect(r, r.out).toMatchObject({ code: 1, ran: ['build-batched'], gh: [START] })
    expect(r.out).toContain('the next version PR brings the next number')
  })

  it.each([['a plain', []], ['an annotated', ['-m', 'release']]])('leaves the version to its commit when main has gone on, with %s tag', (_name, annotate) => {
    const released = git('rev-parse', 'HEAD')
    git('tag', ...annotate, 'v1.2.3')
    git('push', '-q', 'origin', TAG)
    // From the tagged commit it publishes: the tag is read as the commit, not as the object of an annotated tag.
    expect(start({ there: 1 }).ran).toEqual(['build-batched', 'publish'])
    commit('later')
    git('push', '-q', 'origin', 'main')
    const r = start({ there: 1 })
    expect(r, r.out).toMatchObject({ code: 0, ran: ['build-batched', 'publish'], gh: [] })
    expect(git('rev-parse', 'v1.2.3^{}')).toBe(released)
  })

  it('refuses a commit that is not on main', () => {
    commit('unmerged')
    const r = start({ there: 5 })
    expect(r, r.out).toMatchObject({ code: 1, ran: [], gh: [], tag: '' })
  })

  it('asks again when GitHub does not list the runs', () => {
    const r = start({ there: 5, runs: ['no answer', 'no answer', 'one'] })
    expect(r, r.out).toMatchObject({ code: 0, ran: ['build-batched', 'publish'], gh: [] })
  })

  it('starts no second platform build when it cannot see whether there is one', () => {
    const r = start({ there: 5, runs: ['no answer'] })
    expect(r, r.out).toMatchObject({ code: 2, ran: [], gh: [] })
  })
})

describe('publish.ts', () => {
  let at: ReturnType<typeof workspace>

  beforeEach(() => {
    at = workspace()
  })
  afterEach(() => at.remove())

  /** Runs the real script in a workspace of two packages, against an npm that has the platform packages or not. */
  function publish(npm: 'has them' | 'has none' | 'does not answer', version: string, args: string[] = []) {
    const { dir, write } = at
    copyScripts(dir)
    const repository = { type: 'git', url: 'https://github.com/pyreon/pyreon.git' }
    const platforms = platformPackages(ROOT)
    write('.changeset/config.json', {})
    write('packages/core/core/package.json', { name: '@pyreon/core', version, repository, main: './lib/index.js' })
    write('packages/core/compiler/package.json', {
      name: '@pyreon/compiler',
      version,
      repository,
      main: './lib/index.js',
      optionalDependencies: Object.fromEntries(platforms.map((name) => [name, 'workspace:*'])),
    })
    for (const name of platforms) write(`packages/core/compiler/npm/${name.replace('@pyreon/compiler-', '')}/package.json`, { name, version })
    write(
      'npm.ts',
      `globalThis.fetch = (async (url: string) => {
        if (${JSON.stringify(npm)} === 'does not answer') return new Response(null, { status: 503 })
        if (${JSON.stringify(npm)} === 'has none') return new Response(null, { status: 404 })
        return url.endsWith('.tgz') ? new Response(null) : Response.json({ versions: { ${JSON.stringify(version)}: {} } })
      }) as never
      globalThis.setTimeout = ((f: () => void) => (queueMicrotask(f), 0)) as never`,
    )
    // `npm view` finds nothing; `npm publish` (through bunx) writes down where it ran.
    write('bin/npm', '#!/bin/sh\nexit 1\n')
    write('bin/bunx', `#!/bin/sh\necho "$(basename "$PWD") $*" >> "${dir}/published.txt"\n`)
    const r = spawnSync('bun', ['--preload', './npm.ts', 'scripts/publish.ts', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: at.path, CI: '' },
    })

    return { code: r.status, out: r.stdout + r.stderr, published: at.lines('published.txt') }
  }

  it('publishes when npm has every platform package', () => {
    const r = publish('has them', '1.2.3')
    expect(r.published.map((line) => line.split(' ')[0]).sort(), r.out).toEqual(['compiler', 'core'])
    expect(r.code).toBe(0)
  })

  it('publishes nothing without them, and leaves no publish result', () => {
    const r = publish('has none', '1.2.3')
    expect(r.published).toEqual([])
    expect(r.code).toBe(1)
    expect(r.out).toContain(LINUX)
    expect(existsSync(join(at.dir, 'publish-result.json'))).toBe(false)
  })

  it('publishes nothing when npm does not answer', () => {
    const r = publish('does not answer', '1.2.3')
    expect(r.published).toEqual([])
    expect(r.code).not.toBe(0)
  })

  it('publishes the compiler alone only with them, and another package without', () => {
    expect(publish('has none', '1.2.3', ['--only=@pyreon/compiler'])).toMatchObject({ code: 1, published: [] })
    expect(publish('has none', '1.2.3', ['--only=@pyreon/core']).published).toHaveLength(1)
  })

  it('does not ask for them in a dry run, nor for a snapshot, which has none', () => {
    expect(publish('has none', '1.2.3', ['--dry-run']).published).toHaveLength(2)
    rmSync(join(at.dir, 'published.txt'))
    expect(publish('has none', '1.2.4-alpha-20261224', ['--tag', 'next']).published).toHaveLength(2)
  })
})

describe('the workflows', () => {
  interface Job {
    needs?: string | string[]
    if?: string
    permissions?: Record<string, string>
    'timeout-minutes'?: string
    steps: { name?: string; run?: string; if?: string; uses?: string; with?: Record<string, string>; env?: Record<string, string> }[]
  }
  interface Workflow {
    concurrency: Record<string, string>
    jobs: Record<string, Job>
  }
  const workflow = (file: string) => parseWorkflowYaml(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as unknown as Workflow
  const { jobs: releaseJobs, concurrency } = workflow('release.yml')
  const { jobs: nativeJobs, concurrency: nativeConcurrency } = workflow('release-native.yml')

  it('publish a stable version only through release.ts', () => {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(scripts.release).toBe('bun scripts/release.ts')
    const publishers = Object.entries(releaseJobs).filter(([, job]) =>
      job.steps.some((s) => /publish\.ts|bun run release\b/.test(`${s.run ?? ''} ${s.with?.['publish-script'] ?? ''}`)),
    )
    expect(publishers.map(([name]) => name)).toEqual(['stable', 'resume-publish', 'prerelease'])
    for (const name of ['stable', 'resume-publish']) expect(JSON.stringify(releaseJobs[name])).not.toContain('scripts/publish.ts')
  })

  it('run one release at a time, and let it end', () => {
    expect(concurrency).toEqual({ group: 'release-${{ github.ref }}', 'cancel-in-progress': 'false' })
    expect(nativeConcurrency).toEqual({ group: 'release-native-${{ github.ref }}', 'cancel-in-progress': 'false' })
  })

  it.each(['stable', 'resume-publish'])('give %s more time than it waits for the platform packages', (name) => {
    // Build and publish took up to 15 minutes, npm's visibility up to 7 (0.59.1, 0.60.0).
    expect(Number(releaseJobs[name]!['timeout-minutes'])).toBeGreaterThan((WAIT_MS + CACHE_MS) / 60_000 + 15 + 7)
  })

  // Without a status function GitHub skips a job when one before it failed, and a failed `stable` is what these are for.
  it('look for a release to resume, and resume it, also after a failed job', () => {
    expect(releaseJobs['resume-detect']).toMatchObject({ needs: 'stable', if: "always() && github.ref == 'refs/heads/main' && needs.stable.result != 'cancelled'" })
    expect(releaseJobs['resume-publish']).toMatchObject({ needs: 'resume-detect', if: "${{ !cancelled() && needs.resume-detect.outputs.version != '' }}" })
    expect(releaseJobs['resume-finalize']).toMatchObject({ needs: 'resume-publish', if: "${{ !cancelled() && needs.resume-publish.result == 'success' }}" })
  })

  it('resume a version from its tag, and let release.ts look for the platform build', () => {
    const { steps, permissions } = releaseJobs['resume-publish']!
    expect(steps.find((s) => s.uses?.startsWith('actions/checkout@'))!.with).toEqual({ ref: 'refs/tags/v${{ needs.resume-detect.outputs.version }}' })
    expect(steps.find((s) => s.run === 'bun run release')!.env).toHaveProperty('GH_TOKEN')
    expect(permissions).toEqual({ contents: 'read', 'id-token': 'write', actions: 'read' })
  })

  it('let release.ts start release-native.yml', () => {
    expect(releaseJobs.stable!.permissions).toMatchObject({ contents: 'write', actions: 'write' })
    expect(releaseJobs.stable!.steps.find((s) => s.with?.['publish-script'])!.env).toHaveProperty('GH_TOKEN')
  })

  /** Runs a step's script in `at`, as GitHub does. */
  function runStep(at: ReturnType<typeof workspace>, script: string, env: Record<string, string> = {}) {
    const output = join(at.dir, 'output.txt')
    const r = spawnSync('bash', ['-e', '-c', script], { cwd: at.dir, encoding: 'utf8', timeout: 10_000, env: { ...process.env, ...env, PATH: at.path, GITHUB_OUTPUT: output } })
    const outputs = Object.fromEntries(at.lines('output.txt').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))

    return { code: r.status, out: r.stdout + r.stderr, outputs }
  }

  describe('look for a release to resume', () => {
    let at: ReturnType<typeof workspace>
    beforeEach(() => {
      at = workspace()
    })
    afterEach(() => at.remove())

    const TAG = 'abc\\trefs/tags/v1.2.3'
    const RESUMED = { name: 'Resume partial release 1.2.3', conclusion: 'failure' }

    /**
     * `lag` are the exit codes of the looks at npm, `platforms` that of the look for the platform packages, `builds` the
     * states of the release-native.yml runs of the tag.
     */
    function detect(facts: { lag?: number[]; platforms?: number; tag?: string; earlier?: unknown[]; builds?: string[] | 'no answer' }) {
      const step = releaseJobs['resume-detect']!.steps.find((s) => s.run?.includes('--lag-json'))!.run!
      at.write('lag', (facts.lag ?? [1]).join('\n'))
      at.write('looked', '0') // a second call in one test starts at the first line again
      at.write('jobs.json', { jobs: facts.earlier ?? [] })
      at.write(
        'bin/bun',
        `#!/bin/sh
        case "$*" in *platform-packages.ts*) exit ${facts.platforms ?? 0};; esac
        n=$(($(cat looked 2>/dev/null || echo 0) + 1)); echo $n > looked
        code=$(sed -n "\${n}p" lag)
        [ "$code" = 2 ] || echo '${JSON.stringify({ version: '1.2.3', packages: ['@pyreon/core', '@pyreon/router'], partial: true })}'
        exit "$code"\n`,
      )
      // `gh api <path> --jq <query>`: one run, whose jobs are asked for with the real query.
      at.write('builds.json', facts.builds === 'no answer' ? '' : (facts.builds ?? []).map((status) => ({ status })))
      at.write(
        'bin/gh',
        `#!/bin/sh\nfor query; do :; done
        case "$*" in 'run list --workflow release-native.yml --branch v1.2.3 '*) [ -s builds.json ] || exit 1; jq "$query" builds.json; exit;; esac
        case "$2" in */jobs) jq -r "$query" jobs.json;; *) echo 7;; esac\n`,
      )
      at.write('bin/git', `#!/bin/sh\nprintf '${facts.tag ?? TAG}'\n`)
      at.write('bin/sleep', '#!/bin/sh\n')

      return runStep(at, step.replaceAll('${{ github.repository }}', 'pyreon/pyreon'))
    }

    const nothing = { version: '', packages: '', partial: 'true' }
    const all = { version: '1.2.3', packages: '@pyreon/core @pyreon/router', partial: 'true' }

    it('finds a version when npm has its platform packages', () => {
      expect(detect({})).toMatchObject({ code: 0, outputs: all })
    })

    it.each(['in_progress', 'queued', 'pending', 'waiting'])('leaves a version to its platform packages while a run that is %s publishes them', (state) => {
      expect(detect({ platforms: 1, builds: ['completed', state] })).toMatchObject({ code: 0, outputs: nothing })
    })

    // A green run closes the issue that says "Release is red".
    it('is red while a platform package is missing and nobody publishes it', () => {
      for (const builds of [[], ['completed', 'completed']]) {
        const r = detect({ platforms: 1, builds })
        expect(r).toMatchObject({ code: 1, outputs: {} })
        expect(r.out).toContain('::error title=1.2.3 is not released::')
        expect(r.out).toContain('merge the fix with a changeset')
      }
    })

    it('is red when GitHub does not say whether somebody publishes it', () => {
      const r = detect({ platforms: 1, builds: 'no answer' })
      expect(r).toMatchObject({ code: 1, outputs: {} })
      expect(r.out).toContain('Run this workflow again')
    })

    it.each([0, 1])('is red for a version that has no tag, whether npm has its platform packages or not', (platforms) => {
      const r = detect({ platforms, tag: '' })
      expect(r).toMatchObject({ code: 1, outputs: {} })
      expect(r.out).toContain('1.2.3 was never started')
    })

    it('asks npm again, and is red without an answer', () => {
      expect(detect({ lag: [2, 2, 1] })).toMatchObject({ code: 0, outputs: all })
      at.remove()
      at = workspace()
      expect(detect({ lag: [2, 2, 2] })).toMatchObject({ code: 1, outputs: {} })
      expect(detect({ platforms: 2 })).toMatchObject({ code: 1, outputs: {} })
    })

    it('tries a version once, and a try that got no answer about advisories does not count', () => {
      expect(detect({ earlier: [{ ...RESUMED, steps: [{ name: 'Ask npm for advisories', conclusion: 'success' }, { name: 'Build', conclusion: 'failure' }] }] })).toMatchObject({ code: 0, outputs: nothing })
      at.remove()
      at = workspace()
      expect(detect({ earlier: [{ ...RESUMED, steps: [{ name: 'Ask npm for advisories', conclusion: 'failure' }, { name: 'Build', conclusion: 'skipped' }] }] })).toMatchObject({ code: 0, outputs: all })
    })
  })

  it.each([
    ['of which npm has nothing', {}, { version: '1.2.3', packages: ['@pyreon/core', '@pyreon/reactivity', '@pyreon/zero'], partial: false }],
    ['that is partly on npm', { '@pyreon/reactivity': '1.2.3' }, { version: '1.2.3', packages: ['@pyreon/core', '@pyreon/zero'], partial: true }],
  ])('tell a version %s, where the platform packages do not count', (_name, there, expected) => {
    const at = workspace()
    try {
      copyScripts(at.dir)
      at.write('.changeset/config.json', {})
      for (const [dir, name] of [['core/reactivity', 'reactivity'], ['core/core', 'core'], ['zero/zero', 'zero']] as const) at.write(`packages/${dir}/package.json`, { name: `@pyreon/${name}`, version: '1.2.3' })
      at.write('packages/core/compiler/package.json', { optionalDependencies: { [LINUX]: 'workspace:*' } })
      at.write('packages/core/compiler/npm/linux-x64-gnu/package.json', { name: LINUX, version: '1.2.3' })
      at.write(
        'npm.ts',
        `globalThis.fetch = (async (url: string) => {
          const name = url.slice('https://registry.npmjs.org/'.length, -'/latest'.length)
          return Response.json({ version: (${JSON.stringify({ ...there, [LINUX]: '1.2.3' })} as Record<string, string>)[name] ?? '1.2.2' })
        }) as never`,
      )
      const r = spawnSync('bun', ['--preload', './npm.ts', 'scripts/check-published-state.ts', '--lag-json'], { cwd: at.dir, encoding: 'utf8' })
      expect(JSON.parse(r.stdout), r.stderr).toEqual(expected)
      expect(r.status).toBe(1)
    } finally {
      at.remove()
    }
  })

  // `stable` audits the newest commit of main. What is resumed is an older one, so it is asked about on its own.
  describe('ask about the advisories of a resumed version', () => {
    const { steps } = releaseJobs['resume-publish']!
    const ask = steps.findIndex((s) => s.run?.includes('audit-new-advisories.ts'))
    const FOUND = [{ pkg: 'parse5', url: 'https://github.com/advisories/GHSA-1' }, { pkg: 'a\nb%', url: 'u' }]
    let at: ReturnType<typeof workspace>
    beforeEach(() => {
      at = workspace()
    })
    afterEach(() => at.remove())

    /** The audit writes its file only with a verdict (`audit-new-advisories.test.ts`); `null` is none. */
    function audit(blocking: object[] | null) {
      at.write('verdict.json', { level: 'high', blocking })
      at.write('bin/bun', `#!/bin/sh\n${blocking ? 'for file; do :; done; cp verdict.json "$file"' : ''}\nexit ${blocking?.length === 0 ? 0 : 1}\n`)

      return runStep(at, steps[ask]!.run!, { VERSION: '1.2.3', FOUND: join(at.dir, 'found.json') })
    }
    const decide = (partial: string) => runStep(at, steps[ask + 1]!.run!, { VERSION: '1.2.3', PARTIAL: partial, ADVISORIES: audit(FOUND).outputs.advisories! })

    it('on the tag, before anything is installed or published', () => {
      const at = (find: (step: (typeof steps)[number]) => boolean | undefined) => steps.findIndex(find)
      expect(at((s) => s.uses?.startsWith('actions/checkout@'))).toBeLessThan(ask)
      expect(ask + 1).toBeLessThan(at((s) => s.run?.startsWith('bun install')))
      // The name is what `resume-detect` looks for.
      expect(steps[ask]).toMatchObject({ id: 'audit', name: 'Ask npm for advisories' })
      expect(steps[ask]!.run).toContain('--level high')
      expect(steps[ask + 1]!.if).toBe("steps.audit.outputs.advisories != ''")
      expect(steps[ask + 1]!.env).toMatchObject({ PARTIAL: '${{ needs.resume-detect.outputs.partial }}' })
    })

    it('goes on without one', () => {
      expect(audit([])).toMatchObject({ code: 0, outputs: { advisories: '' } })
    })

    it('is red without an answer, and says that the version is not given up', () => {
      const r = audit(null)
      expect(r).toMatchObject({ code: 1, outputs: {} })
      expect(r.out).toContain('is not given up')
    })

    it('gives a version up that is not on npm', () => {
      const r = decide('false')
      expect(r.code).toBe(1)
      expect(r.out).toMatch(/^::error title=1\.2\.3 is given up::parse5 https:\S+GHSA-1, a%0Ab%25 u\. .*the next version PR brings the next number\.$/m)
    })

    it('finishes a version that is partly on npm, and names the advisory', () => {
      const r = decide('true')
      expect(r.code).toBe(0)
      expect(r.out).toMatch(/^::error title=1\.2\.3 has an advisory::parse5 .*it goes out with the next number\.$/m)
    })
  })

  it('create the GitHub Release of a resumed version apart from the npm token', () => {
    const job = releaseJobs['resume-finalize']!
    expect(job.permissions).toEqual({ contents: 'write', actions: 'read' })
    // The version commit is looked up in the history.
    expect(job.steps[0]!.with).toEqual({ 'fetch-depth': '0' })
    expect(job.steps.at(-1)!.run).toBe('bun scripts/heal-release-chain.ts')
  })

  describe('after every platform package is published', () => {
    const job = nativeJobs['continue-release']!

    /**
     * Runs the last step. Each list is what the looks find, in turn: can npm install the platform packages (exit code),
     * is the compiler on npm, and the states of the Release runs.
     */
    function continueRelease(npm: boolean[], runs: (string[] | 'fails')[], platforms: number[] = [0]) {
      const at = workspace()
      try {
        const next = (list: string) => `n=$(($(cat ${list}.n 2>/dev/null || echo 0) + 1)); echo $n > ${list}.n; value=$(sed -n "\${n}p" ${list})`
        at.write('packages/core/compiler/package.json', { version: '1.2.3' })
        at.write('npm', npm.map((there) => (there ? 0 : 22)).join('\n'))
        at.write('runs', runs.map((states) => (states === 'fails' ? states : JSON.stringify(states.map((status) => ({ status }))))).join('\n'))
        at.write('platforms', platforms.join('\n'))
        at.write('bin/bun', `#!/bin/sh\necho "bun $*" >> log.txt\n${next('platforms')}\nexit "\${value:-99}"\n`)
        at.write('bin/curl', `#!/bin/sh\nfor url; do :; done\necho "curl $url" >> log.txt\n${next('npm')}\nexit "\${value:-99}"\n`)
        at.write(
          'bin/gh',
          `#!/bin/sh\nfor query; do :; done\nif [ "$1" = run ]; then echo "\${*%--jq*}" | sed 's/^/gh /' >> asked.txt; ${next('runs')}; [ "$value" != fails ] || exit 1; echo "$value" | jq "$query"; else echo "gh $*" >> log.txt; fi\n`,
        )
        at.write('bin/sleep', '#!/bin/sh\n[ "$1" -lt 60 ] || echo "sleep $1" >> log.txt\n')
        const { code, out } = runStep(at, job.steps.at(-1)!.run!)

        return { code, out, log: at.lines('log.txt'), asked: at.lines('asked.txt') }
      } finally {
        at.remove()
      }
    }

    const PLATFORMS = 'bun scripts/platform-packages.ts 1.2.3'
    const COMPILER = 'curl https://registry.npmjs.org/@pyreon%2Fcompiler/1.2.3'
    const START = 'gh workflow run release.yml --ref main'
    const CACHES = `sleep ${CACHE_MS / 1000}`

    it('runs without the npm token', () => {
      expect(job.needs).toEqual(['publish', 'publish-macos'])
      expect(job.permissions).toEqual({ contents: 'read', actions: 'write' })
    })

    // A build job that failed after its upload leaves its publish jobs green, and then every package is out.
    it('runs when all of them are out, whatever became of the build jobs', () => {
      const runs = (linux: string, macos: string) => {
        const condition = job.if!.replace(/^\$\{\{|\}\}$/g, '').replace('!cancelled()', 'true')

        return evaluate(condition.trim(), { 'needs.publish.result': linux, 'needs.publish-macos.result': macos }, true)
      }
      expect(job.if).toContain('!cancelled() &&')
      expect(runs('success', 'success')).toBe(true)
      for (const other of ['failure', 'skipped', 'cancelled', 'abandoned']) {
        expect(runs('success', other), other).toBe(false)
        expect(runs(other, 'success'), other).toBe(false)
      }
    })

    it('starts the release when no run is left that could publish the version', () => {
      const r = continueRelease([false], [['completed', 'completed']])
      expect(r, r.out).toMatchObject({ code: 0, log: [PLATFORMS, CACHES, COMPILER, START] })
      expect(r.asked[0]).toContain('--workflow release.yml --branch main')
    })

    it('waits until npm can install the platform packages', () => {
      expect(continueRelease([false], [[]], [1, 2, 0])).toMatchObject({ code: 0, log: [PLATFORMS, PLATFORMS, PLATFORMS, CACHES, COMPILER, START] })
    })

    it('starts nothing when the run that waited publishes the version', () => {
      expect(continueRelease([false, false, true], [['in_progress'], ['in_progress']])).toMatchObject({ code: 0, log: [PLATFORMS, CACHES, COMPILER, COMPILER, COMPILER] })
    })

    it.each(['in_progress', 'queued', 'pending', 'waiting'])('starts the release when a run that was %s ends without it', (state) => {
      expect(continueRelease([false, false], [[state], ['completed']])).toMatchObject({ code: 0, log: [PLATFORMS, CACHES, COMPILER, COMPILER, START] })
    })

    it('looks again when GitHub does not answer', () => {
      expect(continueRelease([false, false], ['fails', []])).toMatchObject({ code: 0, log: [PLATFORMS, CACHES, COMPILER, COMPILER, START] })
    })

    it('looks for longer than a release waits', () => {
      expect(Number(job['timeout-minutes'])).toBeGreaterThan((WAIT_MS + CACHE_MS) / 60_000 + 10)
    })
  })
})
