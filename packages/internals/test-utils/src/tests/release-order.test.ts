// @vitest-environment node
// Nothing of a version is on npm before its platform packages are (why: scripts/platform-packages.ts). `release.ts` holds
// the order, `publish.ts` refuses on its own, and the workflows start one another so that nobody waits for ever.

import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { platformPackages } from '../../../../../scripts/platform-packages'
import { release, WAIT_MS, type ReleaseSteps } from '../../../../../scripts/release'
import { parseWorkflowYaml } from '../../../../../scripts/workflow-yaml'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../..')
const LINUX = '@pyreon/compiler-linux-x64-gnu'

describe('release', () => {
  /** Runs a release over the given facts; returns its exit code and the steps with an effect, in order. */
  async function run(facts: { missing?: string[]; tagged?: string | null; head?: string; late?: string[]; build?: number; publish?: number }) {
    const done: string[] = []
    const steps: ReleaseSteps = {
      missing: async () => facts.missing ?? [],
      taggedCommit: () => facts.tagged ?? null,
      head: () => facts.head ?? 'version-commit',
      tag: async (commit) => void done.push(`tag ${commit}`),
      startPlatformBuild: async () => void done.push('start platform build'),
      build: () => (done.push('build'), facts.build ?? 0),
      waitFor: async (packages) => (done.push(`wait for ${packages.length}`), facts.late ?? []),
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
      done: ['tag version-commit', 'start platform build', 'build', 'wait for 2', 'publish'],
    })
  })

  it('publishes nothing while a platform package is missing, and names it', async () => {
    expect(await run({ missing: [LINUX], late: [LINUX] })).toEqual({
      code: 1,
      done: ['tag version-commit', 'start platform build', 'build', 'wait for 1'],
    })
    expect(vi.mocked(console.error).mock.calls.join()).toContain(LINUX)
  })

  it('starts nothing when npm has them all', async () => {
    expect(await run({ tagged: 'version-commit' })).toEqual({ code: 0, done: ['build', 'publish'] })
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
      done: ['tag the-fix', 'start platform build', 'build', 'wait for 1', 'publish'],
    })
  })

  it('ends with the code of a failed build or publish', async () => {
    expect(await run({ build: 3 })).toEqual({ code: 3, done: ['build'] })
    expect((await run({ publish: 4 })).code).toBe(4)
  })
})

describe('publish.ts', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-publish-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function write(file: string, content: unknown): void {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), typeof content === 'string' ? content : JSON.stringify(content))
  }

  /** Runs the real script in a workspace of two packages, against an npm that has the platform packages or not. */
  function publish(npm: 'has them' | 'has none' | 'does not answer', version: string, args: string[] = []) {
    const scripts = join(ROOT, 'scripts')
    for (const file of readdirSync(scripts)) if (file.endsWith('.ts')) cpSync(join(scripts, file), join(dir, 'scripts', file))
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
    for (const [name, body] of [['npm', 'exit 1'], ['bunx', `echo "$(basename "$PWD") $*" >> "${dir}/published.txt"`]] as const) {
      write(`bin/${name}`, `#!/bin/sh\n${body}\n`)
      chmodSync(join(dir, 'bin', name), 0o755)
    }
    const r = spawnSync('bun', ['--preload', './npm.ts', 'scripts/publish.ts', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, CI: '' },
    })
    const log = join(dir, 'published.txt')

    return { code: r.status, out: r.stdout + r.stderr, published: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] }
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
    expect(existsSync(join(dir, 'publish-result.json'))).toBe(false)
  })

  it('publishes nothing when npm does not answer', () => {
    const r = publish('does not answer', '1.2.3')
    expect(r.published).toEqual([])
    expect(r.code).not.toBe(0)
  })

  it('does not ask for them in a dry run, nor for a snapshot, which has none', () => {
    expect(publish('has none', '1.2.3', ['--dry-run']).published).toHaveLength(2)
    rmSync(join(dir, 'published.txt'))
    expect(publish('has none', '1.2.4-alpha-20261224', ['--tag', 'next']).published).toHaveLength(2)
  })
})

describe('the workflows', () => {
  interface Job {
    needs?: string | string[]
    permissions?: Record<string, string>
    'timeout-minutes'?: string
    steps: { name?: string; run?: string; with?: Record<string, string>; env?: Record<string, string> }[]
  }
  const jobsOf = (file: string) => (parseWorkflowYaml(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as unknown as { jobs: Record<string, Job> }).jobs
  const releaseJobs = jobsOf('release.yml')
  const nativeJobs = jobsOf('release-native.yml')

  it('publish a stable version only through release.ts', () => {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(scripts.release).toBe('bun scripts/release.ts')
    const publishers = Object.entries(releaseJobs).filter(([, job]) =>
      job.steps.some((s) => /publish\.ts|bun run release\b/.test(`${s.run ?? ''} ${s.with?.['publish-script'] ?? ''}`)),
    )
    expect(publishers.map(([name]) => name)).toEqual(['stable', 'resume-publish', 'prerelease'])
    for (const name of ['stable', 'resume-publish']) expect(JSON.stringify(releaseJobs[name])).not.toContain('scripts/publish.ts')
  })

  it('give the release job more time than it waits for the platform packages', () => {
    // Build and publish took up to 15 minutes, npm's visibility up to 7 (0.59.1, 0.60.0).
    expect(Number(releaseJobs.stable!['timeout-minutes'])).toBeGreaterThan(WAIT_MS / 60_000 + 15 + 7)
  })

  it('let release.ts start release-native.yml', () => {
    expect(releaseJobs.stable!.permissions).toMatchObject({ contents: 'write', actions: 'write' })
    expect(releaseJobs.stable!.steps.find((s) => s.with?.['publish-script'])!.env).toHaveProperty('GH_TOKEN')
  })

  it.each([
    ['resume a version when npm has its platform packages', { platforms: 0, tag: 'abc\\trefs/tags/v1.2.3' }, { code: 0, version: '1.2.3' }],
    ['leave a version to its platform packages while one is missing', { platforms: 1, tag: 'abc\\trefs/tags/v1.2.3' }, { code: 0, version: '' }],
    ['are red for a version that has no tag', { platforms: 1, tag: '' }, { code: 1, version: undefined }],
  ])('%s', (_name, { platforms, tag }, expected) => {
    const detect = releaseJobs['resume-detect']!.steps.find((s) => s.run?.includes('--lag-json'))!.run!.replaceAll('${{ github.repository }}', 'pyreon/pyreon')
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-detect-'))
    try {
      const lag = JSON.stringify({ version: '1.2.3', packages: ['@pyreon/core'] })
      // The step also reads the JSON with bun; the stub stands before the real one in PATH.
      const bun = spawnSync('sh', ['-c', 'command -v bun'], { encoding: 'utf8' }).stdout.trim()
      const files = {
        bun: `case "$*" in *--lag-json*) echo '${lag}';; *platform-packages.ts*) exit ${platforms};; *) exec '${bun}' "$@";; esac`,
        gh: 'exit 0',
        git: `printf '${tag}'`,
      }
      for (const [name, body] of Object.entries(files)) {
        writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
        chmodSync(join(dir, name), 0o755)
      }
      const output = join(dir, 'output.txt')
      const r = spawnSync('bash', ['-e', '-c', detect], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output } })
      const version = existsSync(output) ? /^version=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1] : undefined
      expect({ code: r.status, version }, r.stdout + r.stderr).toEqual(expected)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('create the GitHub Release of a resumed version apart from the npm token', () => {
    const job = releaseJobs['resume-finalize']!
    expect(job.needs).toBe('resume-publish')
    expect(job.permissions).toEqual({ contents: 'write', actions: 'write' })
    // The version commit is looked up in the history.
    expect(job.steps[0]!.with).toEqual({ 'fetch-depth': '0' })
    expect(job.steps.at(-1)!.run).toBe('bun scripts/heal-release-chain.ts')
  })

  describe('after every platform package is published', () => {
    const job = nativeJobs['continue-release']!

    /** Runs the last step. `npm` and `running` are what each look finds: is the compiler on npm, how many Release runs are left. */
    function continueRelease(npm: boolean[], running: (number | 'fails')[]) {
      const dir = mkdtempSync(join(tmpdir(), 'pyreon-continue-'))
      try {
        const next = (list: string) => `n=$(cat ${list}.n 2>/dev/null || echo 1); echo $((n+1)) > ${list}.n; value=$(sed -n "$n"p ${list})`
        const files = {
          'packages/core/compiler/package.json': '{ "version": "1.2.3" }',
          npm: npm.map((there) => (there ? 0 : 22)).join('\n'),
          running: running.join('\n'),
          'bin/curl': `#!/bin/sh\necho "$*" >> asked.txt\n${next('npm')}\nexit "\${value:-99}"\n`,
          'bin/gh': `#!/bin/sh\nif [ "$1" = run ]; then ${next('running')}; [ "$value" != fails ] || exit 1; echo "$value"; else echo "gh $*" >> started.txt; fi\n`,
          'bin/sleep': '#!/bin/sh\n',
        }
        for (const [file, content] of Object.entries(files)) {
          mkdirSync(dirname(join(dir, file)), { recursive: true })
          writeFileSync(join(dir, file), content)
          if (file.startsWith('bin/')) chmodSync(join(dir, file), 0o755)
        }
        const r = spawnSync('bash', ['-e', '-c', job.steps.at(-1)!.run!], {
          cwd: dir,
          encoding: 'utf8',
          timeout: 10_000,
          env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` },
        })
        const read = (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim().split('\n') : [])

        return { code: r.status, looks: read('asked.txt').length, asked: read('asked.txt')[0], started: read('started.txt') }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    it('runs without the npm token', () => {
      expect(job.needs).toEqual(['publish', 'publish-macos'])
      expect(job.permissions).toEqual({ contents: 'read', actions: 'write' })
    })

    it('starts the release when no run is left that could publish the version', () => {
      const r = continueRelease([false], [0])
      expect(r).toMatchObject({ code: 0, started: ['gh workflow run release.yml --ref main'] })
      expect(r.asked).toContain('https://registry.npmjs.org/@pyreon%2Fcompiler/1.2.3')
    })

    it('starts nothing when the run that waited publishes the version', () => {
      expect(continueRelease([false, false, true], [1, 1])).toMatchObject({ code: 0, looks: 3, started: [] })
    })

    it('starts the release when the run that waited ends without it', () => {
      expect(continueRelease([false, false], [1, 0])).toMatchObject({ code: 0, looks: 2, started: ['gh workflow run release.yml --ref main'] })
    })

    it('looks again when GitHub does not answer', () => {
      expect(continueRelease([false, false], ['fails', 0])).toMatchObject({ code: 0, looks: 2, started: ['gh workflow run release.yml --ref main'] })
    })

    it('looks for longer than a release waits', () => {
      expect(Number(job['timeout-minutes'])).toBeGreaterThan(WAIT_MS / 60_000 + 10)
    })
  })
})
