/**
 * The doc-claims gate rejects a docs page that runs one of our CLIs through a
 * package runner by its UNSCOPED bin name (#4307, #4367): `npx lathe init`
 * fetched the unrelated npm package `lathe` (a solid modeller) on a machine
 * without a local install, and `atlas`, `loom`, `zero` and the rest are taken
 * on npm too. The scoped form runs our CLI either way.
 *
 * Bisect-verified: without `findUnscopedRunnerCommands` the "reported" specs
 * see no finding.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  findUnscopedRunnerCommands,
  pyreonBins,
  RUNNER_COMMAND_ALLOWANCES,
  runDocClaimsGate,
  stringLiteralText,
} from '../doctor/gates/doc-claims'

let root = ''

const put = (rel: string, body: string): void => {
  const p = join(root, rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, body)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-unscoped-'))
  put('packages/tools/lathe/package.json', JSON.stringify({ name: '@pyreon/lathe', bin: { lathe: 'bin/lathe.js' } }))
  put('packages/tools/cli/package.json', JSON.stringify({ name: '@pyreon/cli', bin: { pyreon: 'bin/pyreon.js' } }))
  put('packages/internal/x/package.json', JSON.stringify({ name: '@pyreon/x', private: true, bin: { secret: 'x.js' } }))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const codes = () => findUnscopedRunnerCommands(root).map((f) => f.message)

describe('unscoped package-runner commands in docs', () => {
  it('collects the bins of published @pyreon packages only', () => {
    expect([...pyreonBins(root)]).toEqual([
      ['pyreon', '@pyreon/cli'],
      ['lathe', '@pyreon/lathe'],
    ])
  })

  it('reports npx / bunx / pnpm dlx with an unscoped bin, in docs pages and READMEs', () => {
    put('docs/src/content/docs/lathe.md', '```bash\nnpx lathe init\n```\n- run: bunx pyreon doctor --ci\n')
    put('packages/tools/lathe/README.md', 'Run `pnpm dlx lathe generate`.\n')
    const messages = codes()
    expect(messages).toHaveLength(3)
    expect(messages[0]).toContain('docs/src/content/docs/lathe.md:2')
    expect(messages.join('\n')).toContain('not @pyreon/lathe')
    expect(findUnscopedRunnerCommands(root)[0]!.fix).toContain('npx @pyreon/lathe')
  })

  it('accepts the scoped form, a different word, and a line that names the package on purpose', () => {
    put(
      'docs/src/content/docs/ok.md',
      [
        'npx @pyreon/lathe init',
        'bunx @pyreon/cli doctor',
        'npx lathered and npx pyreonic', // other words that merely start with a bin
        'Use `bunx @pyreon/lathe`; an unscoped `npx lathe` resolves another package.',
        'npx secret', // a private package's bin is not ours to police
      ].join('\n'),
    )
    expect(codes()).toEqual([])
  })

  it('is part of the gate result', async () => {
    put('scripts/check-doc-claims.ts', '')
    put('docs/src/content/docs/a.md', 'npx lathe init\n')
    const result = await runDocClaimsGate({ cwd: root })
    expect(result.findings.some((f) => f.code === 'doc-claims/unscoped-runner-command')).toBe(true)
  })
})

describe('the bin scan and the docs walk take the shapes real repos have', () => {
  it('reads a string `bin` as the bin named after the package', () => {
    // `"bin": "bin/zero.js"` is npm's shorthand for a bin named after the
    // package; reading only the object form would leave `npx zero` unchecked.
    put('packages/zero/zero/package.json', JSON.stringify({ name: '@pyreon/zero', bin: 'bin/zero.js' }))
    expect(pyreonBins(root).get('zero')).toBe('@pyreon/zero')
  })

  it('skips a stray FILE beside the package groups, and a package.json that is not JSON', () => {
    put('packages/README.md', '# packages\n')
    put('packages/tools/broken/package.json', '{ not json')
    expect([...pyreonBins(root).keys()].sort()).toEqual(['lathe', 'pyreon'])
  })

  it('reads the LAST line of a file with no trailing newline to its end', () => {
    // The line text is cut at the next newline; with none left, the slice
    // must run to the end of the file. Cut at index -1 instead, a contrast
    // line ending in the package name loses its last character, stops
    // naming the package, and is reported as a bare instruction.
    put('packages/tools/lathe/README.md', '# lathe\n\n`npx lathe` is not ours; ours is @pyreon/lathe')
    expect(codes()).toEqual([])
    put('packages/tools/lathe/README.md', '# lathe\n\nnpx lathe init')
    expect(codes()).toEqual([
      'packages/tools/lathe/README.md:3: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
    ])
  })
})

// The same command printed by a CLI, written into a diagnostic's `fix`, or
// emitted into a generated README is read and run exactly like one on a docs
// page — `pyreon add @pyreon/loom` printed `npx loom scan .`, and the
// compiler's diagnostics told users to run `npx pyreon upgrade`. Only string
// and template text counts: a source COMMENT is for maintainers.
describe('unscoped runner commands in user-facing source strings', () => {
  it('reports string and template text in published source', () => {
    put('packages/tools/cli/src/recipes.ts', "export const usage = `# scan\nnpx lathe init`\n")
    put('packages/core/compiler/src/diag.ts', "export const fix = 'Upgrade (`bunx pyreon upgrade`).'\n")
    expect(codes().sort()).toEqual([
      'packages/tools/cli/src/recipes.ts:2: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
      'packages/core/compiler/src/diag.ts:1: `bunx pyreon` runs the npm package named "pyreon", not @pyreon/cli, when it is not installed locally.',
    ].sort())
  })

  it('ignores comments, code, tests, fixtures and type declarations', () => {
    put('packages/tools/cli/src/a.ts', '// npx lathe init\n/* bunx pyreon doctor */\nconst npx = 1; npx lathe\n')
    put('packages/tools/cli/src/tests/a.test.ts', "const s = 'npx lathe init'\n")
    put('packages/tools/cli/src/b.test.ts', "const s = 'npx lathe init'\n")
    put('packages/tools/cli/src/fixtures/c.ts', "const s = 'npx lathe init'\n")
    put('packages/tools/cli/src/d.d.ts', "declare const s: 'npx lathe init'\n")
    expect(codes()).toEqual([])
  })

  it('honours the narrow, reasoned allowance and nothing wider', () => {
    const scaffold = 'packages/zero/create-multiplatform/src/scaffold.ts'
    expect(RUNNER_COMMAND_ALLOWANCES.get(scaffold)?.reason).toMatch(/@pyreon\/native-cli/)
    put('packages/native/cli/package.json', JSON.stringify({ name: '@pyreon/native-cli', bin: { 'pyreon-native': 'bin/cli.js' } }))
    put(scaffold, 'const phase = `npx pyreon-native build --target=ios`\nconst other = `npx lathe init`\n')
    // The allowed bin in the allowed file passes; another bin there does not.
    expect(codes()).toEqual([
      `${scaffold}:2: \`npx lathe\` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.`,
    ])
    // The same allowed bin in any other file is reported.
    put('packages/zero/create-zero/src/x.ts', 'const s = `npx pyreon-native build`\n')
    expect(codes()).toContain(
      'packages/zero/create-zero/src/x.ts:1: `npx pyreon-native` runs the npm package named "pyreon-native", not @pyreon/native-cli, when it is not installed locally.',
    )
  })
})

describe('stringLiteralText', () => {
  it('keeps string, template and JSX text at the same offsets, blanks comments and code', () => {
    const src = "a('x') // c\nb(`t ${f('in')} u`) /* d */ \"q\\\"r\""
    const out = stringLiteralText(src, 'a.ts')
    expect(out).toHaveLength(src.length)
    expect(out.split('\n')).toHaveLength(2)
    expect(out.replace(/\s+/g, ' ').trim()).toBe("'x' `t ${ 'in' } u` \"q\\\"r\"")
  })
})

// #4756 review: the hand-rolled scanner had four blind spots. The scanner is
// now the TypeScript parser; each spot gets a spec.
describe('unscoped runner commands — parser blind spots', () => {
  it('an escaped // inside a regex literal does not hide a real string later on the line', () => {
    put('packages/tools/cli/src/a.ts', "const r = /https:\\/\\//; const s = 'npx lathe init'\n")
    expect(codes()).toEqual([
      'packages/tools/cli/src/a.ts:1: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
    ])
  })

  it('a regex containing a backtick does not turn a later comment into a string', () => {
    put('packages/tools/cli/src/b.ts', "const r = /`/\n// run npx lathe init by hand\nexport {}\n")
    expect(codes()).toEqual([])
  })

  it('JSX text is user-facing and is scanned', () => {
    put('packages/tools/cli/src/c.tsx', 'export const Hint = () => <p>Run npx lathe init first.</p>\n')
    expect(codes()).toEqual([
      'packages/tools/cli/src/c.tsx:1: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
    ])
  })

  it('the bin is found before an escaped newline, a full stop and a comma — not inside a file name', () => {
    put(
      'packages/tools/cli/src/d.ts',
      [
        "export const a = 'npx lathe\\nnext'",
        "export const b = 'then run npx lathe.'",
        "export const c = 'npx pyreon, then'",
        "export const d = 'see npx lathe.js for the shim'",
      ].join('\n'),
    )
    expect(codes().sort()).toEqual(
      [
        'packages/tools/cli/src/d.ts:1: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
        'packages/tools/cli/src/d.ts:2: `npx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
        'packages/tools/cli/src/d.ts:3: `npx pyreon` runs the npm package named "pyreon", not @pyreon/cli, when it is not installed locally.',
      ].sort(),
    )
  })
})

// `bun create zero` in the examples index passed the gate: it read runners
// only, and neither the examples nor the site's JSON.
describe('create / init commands', () => {
  beforeEach(() => {
    put('packages/zero/create-zero/package.json', JSON.stringify({ name: '@pyreon/create-zero', bin: { 'create-pyreon-app': 'a.js', 'create-zero': 'b.js' } }))
  })

  it('reports an unscoped starter name for every package manager, with the scoped command as the fix', () => {
    put('examples/README.md', ['bun create zero', 'npm create zero@latest my-app', 'pnpm create pyreon-app', 'yarn create zero', 'npm init zero'].join('\n'))
    const findings = findUnscopedRunnerCommands(root)

    expect(findings.map((f) => f.location?.relPath)).toEqual(Array.from({ length: 5 }, () => 'examples/README.md'))
    expect(findings.map((f) => f.fix)).toEqual([
      "Write `bun create @pyreon/zero` (the package's create-zero binary).",
      "Write `npm create @pyreon/zero` (the package's create-zero binary).",
      "Write `pnpm create @pyreon/zero` (the package's create-pyreon-app binary).",
      "Write `yarn create @pyreon/zero` (the package's create-zero binary).",
      "Write `npm init @pyreon/zero` (the package's create-zero binary).",
    ])
    expect(findings[0]!.message).toBe('examples/README.md:1: `bun create zero` runs the npm package named "create-zero", not @pyreon/create-zero, when it is not installed locally.')
  })

  it('accepts the scoped form, other starters, a plain word and a line that names ours on purpose', () => {
    put(
      'README.md',
      [
        'npm create @pyreon/zero@latest my-app',
        'bun create @pyreon/zero my-app',
        'npm create vite@latest',
        'npm init -y',
        'Viewport writes create zero new elements.',
        'bun create zero-gravity',
        'Use `bun create @pyreon/zero`, not `bun create zero`.',
      ].join('\n'),
    )
    expect(codes()).toEqual([])
  })

  it('is silent when no published package ships a create- binary', () => {
    rmSync(join(root, 'packages/zero/create-zero'), { recursive: true })
    put('examples/README.md', 'bun create zero\nnpx lathe init\n')
    expect(codes()).toHaveLength(1)
  })
})

describe('the other ways to write a runner command', () => {
  it('reports a versioned name, `bun x`, `npm exec` and a flag before the name', () => {
    put('docs/src/content/docs/a.md', ['npx lathe@latest init', 'bunx lathe@^1.2.3 init', 'bun x lathe init', 'npm exec lathe', 'npm exec -- lathe init', 'npx --yes lathe init'].join('\n'))
    expect(codes()).toHaveLength(6)
  })

  it('does not take an e-mail address or a package path for a versioned name', () => {
    put('docs/src/content/docs/a.md', ['npx lathe-extra', 'npx lathe/sub', 'npx @lathe/x'].join('\n'))
    expect(codes()).toEqual([])
  })

  it('reads the site JSON line by line: a code sample that installs the package does not excuse the command under it', () => {
    put('docs/src/site/content/products/lathe.json', JSON.stringify({ code: 'bun add -D @pyreon/lathe\nbunx lathe init', other: 'x' }, null, 1))
    expect(codes()).toEqual([
      'docs/src/site/content/products/lathe.json:2: `bunx lathe` runs the npm package named "lathe", not @pyreon/lathe, when it is not installed locally.',
    ])
    put('docs/src/site/content/products/lathe.json', JSON.stringify({ code: 'bun add -D @pyreon/lathe\nbunx @pyreon/lathe init' }))
    expect(codes()).toEqual([])
  })

  it('reads the docs of the examples, but not their source, dependencies or build output', () => {
    put('examples/app/README.md', 'npx lathe init\n')
    put('examples/app/NOTES.md', 'npx lathe init\n')
    put('examples/app/src/a.ts', "const s = 'npx lathe init'\n")
    for (const dir of ['node_modules/x', 'dist', 'build']) put(`examples/app/${dir}/README.md`, 'npx lathe init\n')
    expect(codes().map((m) => m.split(':')[0]).sort()).toEqual(['examples/app/NOTES.md', 'examples/app/README.md'])
  })
})
