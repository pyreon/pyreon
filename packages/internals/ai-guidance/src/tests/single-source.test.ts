import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// create-zero and create-multiplatform each used to hand-write the Pyreon
// rules they scaffold, and the two copies drifted (one told assistants to use
// the MCP tools, the other never mentioned them; one forbade "children as a
// function" beside a <For> render callback). Both now render this package.
// This lock fails if rule prose creeps back into either scaffolder's own
// sources, which is how a second hand-maintained copy would start.

const REPO = join(import.meta.dirname, '..', '..', '..', '..', '..')

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? filesUnder(full) : [full]
  })
}

const SCAFFOLDER_SOURCES = [
  ...filesUnder(join(REPO, 'packages/zero/create-zero/templates/_shared/_ai')),
  join(REPO, 'packages/zero/create-zero/src/ai-tools.ts'),
  join(REPO, 'packages/zero/create-multiplatform/src/scaffold.ts'),
]

// Phrases only a rule body would contain. The scaffolders' own frames (title,
// project description, commands) never need them.
const RULE_PROSE = [/destructur/i, /\bruns? once\b/i, /useState/, /\.set\(v\)/, /not `key`/, /createReactiveContext/]

describe('one source for the scaffolded AI guidance', () => {
  it('finds the scaffolder sources it guards', () => {
    expect(SCAFFOLDER_SOURCES.length).toBeGreaterThanOrEqual(6)
  })

  it.each(SCAFFOLDER_SOURCES.map((f) => [f.slice(REPO.length + 1), f]))(
    '%s carries no rule prose of its own',
    (_rel, file) => {
      const text = readFileSync(file, 'utf8')
      expect(RULE_PROSE.filter((re) => re.test(text)).map(String)).toEqual([])
    },
  )
})
