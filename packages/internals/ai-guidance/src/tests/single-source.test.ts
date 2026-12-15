import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// create-zero and create-multiplatform each used to hand-write the Pyreon
// rules they scaffold, and the copies drifted: one told assistants to use the
// MCP tools and the other never mentioned them, and one forbade "children as a
// function" beside a <For> render callback. A Copilot "quick reference" table
// survived the first consolidation and pointed at packages the project might
// not install. Both scaffolders now render this package.
//
// The lock is STRUCTURAL for the AI overlay files: each is only a frame — YAML
// frontmatter, headings, at most one intro paragraph — around exactly one
// `{{principles}}` placeholder. Any list, table, code fence or second
// paragraph is content, and content belongs in `src/rules.ts`.

const REPO = join(import.meta.dirname, '..', '..', '..', '..', '..')
const AI_DIR = join(REPO, 'packages/zero/create-zero/templates/_shared/_ai')

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)

    return statSync(full).isDirectory() ? filesUnder(full) : [full]
  })
}

/** What a frame file holds besides its placeholder: the problems, or `[]`. */
function frameProblems(text: string): string[] {
  const problems: string[] = []
  const placeholders = text.match(/\{\{principles\}\}/g)?.length ?? 0
  if (placeholders !== 1) problems.push(`has ${placeholders} {{principles}} placeholders, want 1`)
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '').replace('{{principles}}', '')
  const paragraphs = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && !/^#{1,6} /.test(b))
  if (paragraphs.length > 1) problems.push(`has ${paragraphs.length} paragraphs outside headings, want at most 1`)
  for (const p of paragraphs) {
    if (/^\s*([-*+]|\d+\.)\s/m.test(p)) problems.push('has a list')
    if (/^\s*\|/m.test(p)) problems.push('has a table')
    if (p.includes('```')) problems.push('has a code fence')
  }

  return problems
}

const FRAMES = filesUnder(AI_DIR)

// The other two scaffolder sources hold code, so they get a phrase check
// instead: these only appear in a rule body.
const CODE_SOURCES = [
  join(REPO, 'packages/zero/create-zero/src/ai-tools.ts'),
  join(REPO, 'packages/zero/create-multiplatform/src/scaffold.ts'),
]

const RULE_PROSE = [/destructur/i, /\bruns? once\b/i, /useState/, /\.set\(v\)/, /not `key`/, /createReactiveContext/]

describe('one source for the scaffolded AI guidance', () => {
  it('finds the frame files it guards', () => {
    expect(FRAMES.length).toBeGreaterThanOrEqual(4)
  })

  it.each(FRAMES.map((f) => [f.slice(REPO.length + 1), f]))('%s is only a frame around {{principles}}', (_rel, file) => {
    const text = readFileSync(file, 'utf8')
    expect(frameProblems(text)).toEqual([])
    // Headings, frontmatter and the intro paragraph carry no rule prose either.
    expect(RULE_PROSE.filter((re) => re.test(text)).map(String)).toEqual([])
  })

  it('the frame check rejects content (a list, a table, a second paragraph)', () => {
    expect(frameProblems('# T\n\nIntro.\n\n{{principles}}\n')).toEqual([])
    expect(frameProblems('# T\n\n{{principles}}\n\n| a | b |\n|---|---|\n')).toContain('has a table')
    expect(frameProblems('# T\n\nIntro.\n\n- do this\n\n{{principles}}\n')).toContain(
      'has 2 paragraphs outside headings, want at most 1',
    )
  })

  it.each(CODE_SOURCES.map((f) => [f.slice(REPO.length + 1), f]))('%s carries no rule prose of its own', (_rel, file) => {
    const text = readFileSync(file, 'utf8')
    expect(RULE_PROSE.filter((re) => re.test(text)).map(String)).toEqual([])
  })
})
