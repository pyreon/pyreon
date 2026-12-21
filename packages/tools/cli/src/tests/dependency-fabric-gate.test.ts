/**
 * The dependency-fabric doctor gate.
 *
 * Two behaviours carry the design and both are easy to get wrong quietly:
 *
 * SKIP-WHEN-ABSENT. `pyreon doctor` must never install anything. `pyreon loom`
 * reaches its tool with `npx --yes`, which FETCHES when the package is missing
 * — correct there, because the user typed `loom`. Doctor did not ask for it,
 * so this gate resolves the project's OWN install and skips when there is
 * none. A skipped gate's category is excluded from doctor's mean rather than
 * scored 100, so a project without loom is not awarded dependency health it
 * was never measured for.
 *
 * NO SIDE EFFECTS. An audit that writes files into the audited repo is a bug.
 * The scan runs with `--no-write`, so no `loom-report.json` appears.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  findingsFromReport,
  isEmptyWorkspaceRefusal,
  loomFailureReason,
  resolveLoomBin,
  runDependencyFabricGate,
  suppressedCount,
} from '../doctor/gates/dependency-fabric'

const roots: string[] = []
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))

/** The real @pyreon/loom package directory in this workspace. */
const LOOM_PKG = resolve(__dirname, '../../../loom')
const LOOM_BUILT = existsSync(join(LOOM_PKG, 'bin', 'loom.js'))

/** A workspace with one member; `withLoom` links the real package in. */
function project(withLoom: boolean): string {
  const root = mkdtempSync(join(tmpdir(), 'doctor-fabric-'))
  roots.push(root)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'proj', workspaces: ['packages/*'] }),
  )
  mkdirSync(join(root, 'packages/a/src'), { recursive: true })
  writeFileSync(
    join(root, 'packages/a/package.json'),
    JSON.stringify({ name: '@proj/a', version: '1.0.0', private: true }),
  )
  writeFileSync(
    join(root, 'packages/a/src/index.ts'),
    `import { x } from 'never-declared'\nexport const y = x`,
  )
  if (withLoom) {
    mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
    symlinkSync(LOOM_PKG, join(root, 'node_modules/@pyreon/loom'))
  }

  return root
}

describe('findingsFromReport', () => {
  it("preserves loom's severities rather than re-deciding them", () => {
    // `unused-dep` is INFO in loom because it is lexical evidence, not proof.
    // Promoting it here would turn "verify before removing" into an actionable
    // defect and get a dependency deleted that a bin loads at runtime.
    const findings = findingsFromReport({
      issues: [
        { code: 'phantom-dep', severity: 'error', pkg: '@x/a', dep: 'ghost', message: 'imports ghost' },
        { code: 'unused-dep', severity: 'info', pkg: '@x/a', dep: 'left-pad', message: 'declares left-pad' },
      ],
    })
    expect(findings.map((f) => f.severity)).toEqual(['error', 'info'])
    expect(findings.map((f) => f.code)).toEqual([
      'dependency-fabric/phantom-dep',
      'dependency-fabric/unused-dep',
    ])
    expect(findings.every((f) => f.category === 'architecture')).toBe(true)
  })

  it('an empty report yields no findings, not a fabricated pass', () => {
    expect(findingsFromReport({})).toEqual([])
  })
})

describe('suppressed findings (#5183)', () => {
  const report = {
    issues: [
      { code: 'unused-dep', severity: 'info', pkg: '@x/a', dep: 'peer', message: 'declares peer', ignored: 'the app provides it' },
      { code: 'phantom-dep', severity: 'info', pkg: '@x/a', dep: 'ghost', message: 'imports ghost', ignored: 'hoisted on purpose' },
      { code: 'unused-dep', severity: 'info', pkg: '@x/a', dep: 'left-pad', message: 'declares left-pad' },
    ],
  }

  it('a finding a loom.ignore entry matched is not scored', () => {
    expect(findingsFromReport(report).map((f) => f.message)).toEqual(['declares left-pad'])
  })

  it('their count is reported', () => {
    expect(suppressedCount(report)).toBe(2)
    expect(suppressedCount({})).toBe(0)
  })
})

describe('resolveLoomBin', () => {
  it('finds the project\'s own install', () => {
    if (!LOOM_BUILT) return // built lib asserted below
    expect(resolveLoomBin(project(true))).toBeDefined()
  })

  it('is undefined when the project does not have loom — never a global or a fetch', () => {
    expect(resolveLoomBin(project(false))).toBeUndefined()
  })
})

describe('runDependencyFabricGate', () => {
  it('SKIPS when loom is absent, and says how to include it', async () => {
    const r = await runDependencyFabricGate({ cwd: project(false) })
    expect(r.meta?.skipped).toBe(true)
    expect(r.findings).toEqual([])
    // The reason has to be actionable AND state that nothing was measured —
    // a silent skip reads as "dependency health: fine".
    expect(r.meta?.skipReason).toMatch(/not installed/)
    expect(r.meta?.skipReason).toMatch(/pyreon add @pyreon\/loom/)
    expect(r.meta?.skipReason).toMatch(/Not scored rather than assumed healthy/)
  })

  it.skipIf(!LOOM_BUILT)('runs the scan when loom IS installed', async () => {
    const root = project(true)
    const r = await runDependencyFabricGate({ cwd: root })
    expect(r.meta?.skipped).toBeFalsy()
    expect(r.gate).toBe('dependency-fabric')
    expect(r.category).toBe('architecture')
    // The fixture's undeclared runtime import must surface.
    expect(r.findings.some((f) => f.code === 'dependency-fabric/phantom-dep')).toBe(true)
  })

  it.skipIf(!LOOM_BUILT)('leaves NO loom-report.json behind — an audit must not write', async () => {
    const root = project(true)
    await runDependencyFabricGate({ cwd: root })
    expect(existsSync(join(root, 'loom-report.json'))).toBe(false)
  })

  it('a scan that throws becomes ONE warning, never a crashed audit or a clean pass', async () => {
    // The shape that actually makes loom exit loudly is NO package.json —
    // "point loom at a workspace root". (A manifest merely lacking
    // `workspaces` scans cleanly to zero packages and exits 0; the first cut
    // of this spec assumed otherwise and passed for the wrong reason.)
    // `createRequire` anchors on a PATH, not an existing file, so the linked
    // loom still resolves here — which is exactly the case worth covering.
    if (!LOOM_BUILT) return
    const bare = mkdtempSync(join(tmpdir(), 'doctor-fabric-bare-'))
    roots.push(bare)
    mkdirSync(join(bare, 'node_modules/@pyreon'), { recursive: true })
    symlinkSync(LOOM_PKG, join(bare, 'node_modules/@pyreon/loom'))
    const r = await runDependencyFabricGate({ cwd: bare })
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]?.code).toBe('dependency-fabric/scan-failed')
    expect(r.findings[0]?.severity).toBe('warning')
    // loom's own reason, read from its stderr — not the process error's
    // "Command failed: node …/loom.js scan …", which names nothing.
    expect(r.findings[0]?.message).toMatch(/no package\.json/)
    expect(r.findings[0]?.message).not.toMatch(/Command failed/)
  })

  it('a workspace with ZERO packages is an empty-scan SKIP, not a clean pass or a defect', async () => {
    // loom refuses a root with no member packages (exit 1) rather than
    // reporting a clean scan of nothing. For doctor that must be an EMPTY
    // SCAN: skipped, excluded from the mean, flagged `emptyScan` so the
    // renderer shows it loudly. Neither a clean pass (it measured nothing)
    // nor a scored `scan-failed` warning (the dependencies are not at fault).
    if (!LOOM_BUILT) return
    const cases = [
      { name: 'no-workspaces' },
      { name: 'globs-match-nothing', workspaces: ['packages/*'] },
    ]
    for (const manifest of cases) {
      const root = mkdtempSync(join(tmpdir(), 'doctor-fabric-empty-'))
      roots.push(root)
      writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
      mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
      symlinkSync(LOOM_PKG, join(root, 'node_modules/@pyreon/loom'))
      const r = await runDependencyFabricGate({ cwd: root })
      expect(r.findings, manifest.name).toEqual([])
      expect(r.meta?.scanned, manifest.name).toBe(0)
      expect(r.meta?.skipped, manifest.name).toBe(true)
      expect(r.meta?.emptyScan, manifest.name).toBe(true)
      expect(r.meta?.skipReason, manifest.name).toMatch(/no workspace packages/)
    }
  })

  it('@pyreon/loom is built in this environment — the skipIf specs are NOT free passes', () => {
    // A skipped suite must never masquerade as coverage. If this fires, run
    // `bun run --filter='@pyreon/loom' build`.
    expect(LOOM_BUILT).toBe(true)
  })
})

describe('the gate is registered', () => {
  // Real CLI help, scoped to a fixture so a regression never audits the
  // contributor's repository. The former assertion accepted an audit report
  // because it too named dependency-fabric, hiding the missing help return.
  it('appears in doctor --help\'s gate list so it is discoverable', () => {
    const startedAt = Date.now()
    const out = execFileSync('bun', [resolve(__dirname, '../main.ts'), 'doctor', '--help'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      cwd: project(false),
      timeout: 30_000,
      killSignal: 'SIGKILL',
    })
    expect(
      out,
      `doctor --help took ${Date.now() - startedAt}ms — if this crept back toward ` +
        `the timeout, a heavy static import returned to the --help path ` +
        `(gate-names.ts must stay dependency-free)`,
    ).toContain('dependency-fabric')
    expect(out).toContain('doctor gates:')
  }, 60_000)
})

describe('loom refusal classification', () => {
  it('reads loom\'s reason from stderr, string or Buffer, skipping blank lines', () => {
    const err = Object.assign(new Error('Command failed: node loom.js scan /x'), {
      stderr: '\nloom: /x is not a workspace root — its package.json declares no `workspaces`.\nmore',
    })
    expect(loomFailureReason(err)).toBe(
      'loom: /x is not a workspace root — its package.json declares no `workspaces`.',
    )
    const buf = Object.assign(new Error('Command failed'), { stderr: Buffer.from('loom: bad config\n') })
    expect(loomFailureReason(buf)).toBe('loom: bad config')
  })

  it('reads the shared theme\'s finding block, wrapped or coloured, from a newer loom', () => {
    // A long root path wraps onto its own 3-space continuation line; the
    // reason is the whole message, so the empty-workspace refusal is still
    // recognised (doctor read only the first line and called it a failure).
    const ESC = String.fromCharCode(27)
    const wrapped = Object.assign(new Error('Command failed'), {
      stderr:
        `${ESC}[38;2;248;113;113m✗${ESC}[39m ${ESC}[1mloom scan${ESC}[22m ${ESC}[2m·${ESC}[22m\n` +
        '   /var/folders/very/long/temporary/root is not a workspace root — its package.json declares\n' +
        '   no `workspaces`.\n' +
        '   fix: run it from the root\n',
    })
    const reason = loomFailureReason(wrapped)
    expect(reason).toBe(
      '/var/folders/very/long/temporary/root is not a workspace root — its package.json declares no `workspaces`.',
    )
    expect(isEmptyWorkspaceRefusal(reason)).toBe(true)
    const ascii = Object.assign(new Error('x'), { stderr: 'x loom - unknown command "frobnicate".\n   fix: run loom --help\n' })
    expect(loomFailureReason(ascii)).toBe('unknown command "frobnicate".')
  })

  it('falls back to the error\'s first line when stderr is empty or absent', () => {
    expect(loomFailureReason(Object.assign(new Error('spawn failed\ndetail'), { stderr: '' }))).toBe('spawn failed')
    expect(loomFailureReason(new Error('ENOENT'))).toBe('ENOENT')
  })

  it('classifies only loom\'s two empty-workspace refusals as empty', () => {
    expect(isEmptyWorkspaceRefusal('loom: /x is not a workspace root — its package.json declares no `workspaces`.')).toBe(true)
    expect(isEmptyWorkspaceRefusal('loom: /x/package.json declares workspaces, but its globs match no packages.')).toBe(true)
    expect(isEmptyWorkspaceRefusal('[Pyreon] loom: no package.json at /x — point loom at a workspace root.')).toBe(false)
    expect(isEmptyWorkspaceRefusal('loom: invalid config')).toBe(false)
  })
})
