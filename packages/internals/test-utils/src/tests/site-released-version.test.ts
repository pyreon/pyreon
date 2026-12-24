// @vitest-environment node
// pyreon.dev/releases shows a version once npm has it: docs.yml asks npm and hands the answer to the build, and
// release.yml deploys the site again when a release is complete. What the page does with the answer is tested in docs/.

import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseWorkflowYaml } from '../../../../../scripts/workflow-yaml'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../..')

interface Job {
  needs?: string | string[]
  if?: string
  outputs?: Record<string, string>
  permissions?: Record<string, string>
  steps: { id?: string; name?: string; if?: string; run?: string; env?: Record<string, string> }[]
}

const jobsOf = (file: string) =>
  (parseWorkflowYaml(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as unknown as { jobs: Record<string, Job> }).jobs

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-site-version-'))
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Runs a step as GitHub does (`bash -e`), with the given commands first in PATH; returns its code, log and outputs. */
function runStep(script: string, commands: Record<string, string> = {}, cwd = dir) {
  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  writeFileSync(join(dir, 'step.sh'), script)
  const output = join(dir, 'output.txt')
  writeFileSync(output, '')
  const r = spawnSync('bash', ['-e', join(dir, 'step.sh')], { cwd, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output } })

  return { code: r.status, log: r.stdout + r.stderr, output: readFileSync(output, 'utf8') }
}

describe('docs.yml', () => {
  const steps = jobsOf('docs.yml').build!.steps
  const ask = steps.findIndex((s) => s.id === 'npm')
  // `timeout` is a Linux command; here it names itself GNU and drops its first argument.
  const timeout = 'if [ "$1" = --version ]; then echo "GNU coreutils"; exit; fi\nshift; exec "$@"'
  const askNpm = (npm: string) => runStep(steps[ask]!.run!, { npm, timeout }, ROOT)

  it('hands npm’s versions to the build that follows', () => {
    const build = steps.findIndex((s) => s.name === 'Build docs')
    expect(ask).toBeGreaterThanOrEqual(0)
    expect(build).toBeGreaterThan(ask)
    expect(steps[build]!.env).toMatchObject({ PYREON_NPM_VERSIONS: '${{ steps.npm.outputs.versions }}' })
  })

  it('writes the versions in one line', () => {
    expect(askNpm(`echo '["1.0.0-rc.0","1.0.0"]'`)).toMatchObject({ code: 0, output: 'versions=1.0.0-rc.0 1.0.0\n' })
  })

  it.each([
    ['fails', 'exit 1'],
    ['answers with an error', `echo '{"error":{"code":"E500"}}'; exit 1`],
    ['answers with something that is not JSON', 'echo "<html>"'],
  ])('goes on with a warning when npm %s', (_name, npm) => {
    const r = askNpm(npm)
    expect(r).toMatchObject({ code: 0, output: 'versions=\n' })
    expect(r.log).toContain('::warning')
  })
})

describe('release.yml', () => {
  const jobs = jobsOf('release.yml')

  it('deploys the site after a complete release, first or resumed', () => {
    const site = jobs.site!
    expect(site.needs).toEqual(['stable', 'resume-publish'])
    expect(site.if).toBe("${{ !cancelled() && (needs.stable.outputs.released == 'true' || needs.resume-publish.outputs.released == 'true') }}")
    expect(site.permissions).toEqual({ actions: 'write' })
    expect(site.steps.map((s) => s.run)).toEqual(['gh workflow run docs.yml --ref main --repo "$GITHUB_REPOSITORY"'])
  })

  it.each(['stable', 'resume-publish'])('%s says so only after npm shows the release, and only when it published something', (name) => {
    const { steps, outputs } = jobs[name]!
    const verify = steps.findIndex((s) => s.run?.includes('--wait-for-publish'))
    const note = steps.findIndex((s) => s.id === 'released')
    expect(outputs).toEqual({ released: '${{ steps.released.outputs.released }}' })
    expect(note).toBe(verify + 1)
    // Without a condition a step runs only when every step before it succeeded.
    if (steps[note]!.if) expect([steps[verify]!.id, steps[note]!.if]).toEqual(['verify', "${{ !cancelled() && steps.verify.outcome == 'success' }}"])
    for (const [published, released] of [[['@pyreon/core'], true], [[], false]] as const) {
      writeFileSync(join(dir, 'publish-result.json'), JSON.stringify({ version: '1.2.3', published }))
      expect(runStep(steps[note]!.run!)).toMatchObject({ code: 0, output: `released=${released}\n` })
    }
  })
})
