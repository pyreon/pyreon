import '../ui-init'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { renderToString } from '@pyreon/runtime-server'
import { PyreonUI } from '@pyreon/ui-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { collect } from '../../../vite-plugins/site-releases'
import page from '../content/pages/project/releases.json'
import type { ProjectPage } from '../content/types-site'
import { ProjectPageView } from '../pages/ProjectPage'
import { siteTheme } from '../theme'

/** `/releases` from a repository on disk and the versions npm has, as the docs build puts it together. */
describe('/releases', () => {
  let root: string

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'pyreon-releases-'))
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), text)
    }
    const change = (pr: number, text: string) => `- [#${pr}](https://x) [\`a\`](https://x) Thanks [@v](https://x)! - ${text}\n`
    write('packages/core/core/package.json', '{ "name": "@pyreon/core" }')
    write(
      'packages/core/core/CHANGELOG.md',
      `# @pyreon/core\n\n## 0.63.0\n\n### Minor Changes\n\n${change(3, 'Third.')}\n## 0.62.0\n\n### Patch Changes\n\n${change(2, 'Second.')}\n## 0.61.0\n\n### Minor Changes\n\n${change(1, 'First.')}`,
    )
    write('.changeset/README.md', 'How to add one.')
    write('.changeset/taken.md', '---\n"@pyreon/core": minor\n---\n\nThird.\n')
    write('.changeset/new.md', '---\n"@pyreon/core": patch\n---\n\nFourth.\n')
    write('.changeset/pre.json', '{ "mode": "pre", "tag": "rc", "changesets": ["taken"] }')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  async function text(npmVersions?: string): Promise<string> {
    const html = await renderToString(
      <PyreonUI theme={siteTheme}>
        <ProjectPageView view={{ page: page as ProjectPage, releases: collect(root, npmVersions) }} />
      </PyreonUI>,
    )

    return html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n')
  }

  it('shows a version, and that it brought one npm never had', async () => {
    const shown = await text('0.60.0 0.61.0 0.63.0')
    expect(shown).toMatch(/\n0\.63\.0\n1 minor · 1 patch changes\nincludes 0\.62\.0, never published to npm\n/)
    expect(shown).not.toMatch(/\n0\.62\.0\n/)
    expect(shown).toMatch(/\n0\.61\.0\n1 minor · 0 patch changes\nFirst\./)
    expect(shown).toContain('1 changeset waiting for the next release')
  })

  it('counts a version npm does not have yet as waiting', async () => {
    const shown = await text('0.60.0 0.61.0 0.62.0')
    expect(shown).not.toContain('0.63.0')
    expect(shown).toMatch(/\n0\.62\.0\n0 minor · 1 patch changes\nSecond\./)
    expect(shown).toContain('2 changesets waiting for the next release')
  })

  it('shows every version of the changelogs without an answer from npm', async () => {
    const shown = await text()
    for (const version of ['0.63.0', '0.62.0', '0.61.0']) expect(shown).toContain(`\n${version}\n`)
    expect(shown).not.toContain('never published')
  })
})
