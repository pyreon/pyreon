import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findUnknownPyreonCommands } from '../doctor/gates/doc-claims-pyreon-commands'

let root = ''
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** The unknown commands the check finds in one file of a repository. */
function found(path: string, text: string): string[] {
  root = mkdtempSync(join(tmpdir(), 'pyreon-commands-'))
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)

  return findUnknownPyreonCommands(root).map((f) => /`pyreon (.*)` does/.exec(f.message)?.[1] ?? f.message)
}

const PAGE = 'docs/src/content/docs/page.md'

describe('a `pyreon` command named in the docs exists', () => {
  it.each([
    ['a code span', PAGE, 'Run `pyreon native` now.', ['native']],
    ['a line of a code block', PAGE, '```bash\npyreon upgrade --write\n$ pyreon repair\n```', ['repair']],
    ['behind a runner', PAGE, 'npx pyreon repair and bunx @pyreon/cli@latest mend', ['repair', 'mend']],
    ['a word behind doctor', PAGE, '`pyreon doctor explain "x"`, `pyreon doctor diagnose "x"`', ['doctor explain']],
    ['a README', 'packages/tools/x/README.md', '`pyreon repair`', ['repair']],
    ['a changeset', '.changeset/x.md', '`pyreon repair`', ['repair']],
    ['an error text', 'packages/tools/x/src/index.ts', "throw new Error('[Pyreon] Broken. Run `pyreon repair`.')", ['repair']],
    ['a manifest', 'packages/tools/x/src/manifest.ts', 'export default { summary: `Use \\`pyreon repair\\`` }', ['repair']],
  ])('reports %s', (_name, path, text, commands) => {
    expect(found(path, text)).toEqual(commands)
  })

  it.each([
    ['running text', PAGE, 'The pyreon plugin, import pyreon from "x", zero pyreon deps, `pyreon({ islands })`.'],
    ['a wrapped line of running text', PAGE, 'compares the\npyreon arm with the others\n\n```bash\nls\n```\n\nand the\npyreon arm again'],
    ['every command, with flags', PAGE, '`pyreon doctor --only lint`, `pyreon doctor`, `pyreon check src`, `pyreon <command>`, `pyreon-native check`'],
    ['a released changelog', 'packages/tools/x/CHANGELOG.md', '`pyreon repair`'],
    ['a comment', 'packages/tools/x/src/index.ts', '// `pyreon repair` is no command\nexport const x = 1'],
  ])('leaves %s alone', (_name, path, text) => {
    expect(found(path, text)).toEqual([])
  })

  it('holds for this repository', () => {
    expect(findUnknownPyreonCommands(resolve(__dirname, '..', '..', '..', '..', '..')).map((f) => f.message)).toEqual([])
  }, 60_000)
})
