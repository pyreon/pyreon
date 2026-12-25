/**
 * `{{@version}}` in a docs page is the released version (vite-plugins/released-version.ts), so the commands of the upgrade
 * chapter go to the newest patch without an edit per release.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import pageMarkdown, { ROBOTS } from '../../vite-plugins/page-markdown'
import releasedVersion, { fillVersions, releases, releasesIn } from '../../vite-plugins/released-version'

const REPO = resolve(import.meta.dirname, '../../..')
const DOCS = join(REPO, 'docs/src/content/docs')
const RELEASES = releases()
const CHANGELOG = '# @pyreon/cli\n\n## 1.0.0-rc.0\n\n## 0.61.0\n\n### Minor Changes\n\n- ## 9.9.9\n\n## 0.60.2\n\n## 0.60.1\n\n## 0.6.4\n'

/** The code blocks of a page, as they stand between their fences. */
const codeIn = (page: string): string => [...page.matchAll(/^( *)```.*\n([\s\S]*?)^\1```$/gm)].map((m) => m[2]).join('\n')

describe('the released version', () => {
  it('is the newest release, and never a pre-release', () => {
    expect(releasesIn(CHANGELOG)).toEqual(['0.61.0', '0.60.2', '0.60.1', '0.6.4'])
    expect(fillVersions('--to {{@version}} --exact', releasesIn(CHANGELOG), 'a.md')).toBe('--to 0.61.0 --exact')
  })

  it('is the newest one of a line that is named', () => {
    expect(fillVersions('{{@version:0.60}} {{@version:0.6}}', releasesIn(CHANGELOG), 'a.md')).toBe('0.60.2 0.6.4')
  })

  it('stops the build for a line without a release and for a marker it does not know', () => {
    expect(() => fillVersions('{{@version:0.62}}', releasesIn(CHANGELOG), 'a.md')).toThrow(/a\.md: "\{\{@version:0\.62\}\}" has no release/)
    expect(() => fillVersions('{{@version}}', [], 'a.md')).toThrow(/has no release/)
    expect(() => fillVersions('{{@versoin}}', releasesIn(CHANGELOG), 'a.md')).toThrow(/malformed/)
  })

  it('is the same in the changelogs of the CLI and of the packages it raises', () => {
    expect(RELEASES[0]).toBe(releasesIn(readFileSync(join(REPO, 'packages/core/core/CHANGELOG.md'), 'utf8'))[0])
  })

  it('is filled into the pages of the docs, and nothing else is touched', () => {
    const plugin = releasedVersion(() => releasesIn(CHANGELOG))
    const transform = (code: string, id: string) => (plugin.transform as unknown as (c: string, i: string) => { code: string } | null)(code, id)
    expect(transform('{{@version}}', '/r/docs/src/content/docs/a.md?v=1')?.code).toBe('0.61.0')
    expect(transform('{{ count }}', '/r/docs/src/content/docs/a.md')).toBeNull()
    expect(transform('{{@version}}', '/r/docs/src/content/blog/a.md')).toBeNull()
  })
})

describe('the pages', () => {
  it('have the marker in code blocks only, and every one has a release', () => {
    let used = 0
    for (const file of readdirSync(DOCS, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'))) {
      const page = readFileSync(join(DOCS, file), 'utf8')
      const count = (text: string): number => text.split('{{@').length - 1
      if (count(page) === 0) continue
      used += count(page)
      expect(count(codeIn(page)), `${file}: markers in code blocks`).toBe(count(page))
      expect(fillVersions(page, RELEASES, file)).not.toContain('{{@')
    }
    expect(used).toBeGreaterThan(0)
  })

  // A chapter is written before its release, when its line has no version to name yet, so it may have no command.
  it('the upgrade chapter: the way for everybody goes to the newest release, a command in a chapter from 0.60 on to the newest of its line', () => {
    const [general, ...chapters] = readFileSync(join(DOCS, 'upgrading-to-v1.md'), 'utf8').split(/^## Upgrading from \S+ to /m)
    const targets = (text: string): Set<string> => new Set([...text.matchAll(/npx @pyreon\/cli@latest upgrade --to (\S+)/g)].map((m) => m[1]!))
    expect(targets(general!)).toEqual(new Set(['{{@version}}']))
    const newer = chapters.filter((chapter) => !/^0\.5\d/.test(chapter))
    expect(newer.some((chapter) => targets(chapter).size > 0)).toBe(true)
    for (const chapter of newer) {
      const line = chapter.split('\n')[0]
      for (const target of targets(chapter)) expect(target, `the chapter for ${line}`).toBe(`{{@version:${line}}}`)
    }
  })
})

describe('the Markdown of a page', () => {
  const emitted = (ssr: boolean): Map<string, string> => {
    const files = new Map<string, string>()
    const plugin = pageMarkdown() as unknown as { configResolved: (c: unknown) => void; generateBundle: (this: unknown) => void }
    plugin.configResolved({ build: { ssr } })
    plugin.generateBundle.call({ emitFile: (f: { fileName: string; source: string }) => files.set(f.fileName, f.source) })

    return files
  }

  it('is there for every page, with the released version', () => {
    const files = emitted(false)
    const pages = readdirSync(DOCS, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md') && f !== 'index.md')
    expect([...files.keys()].sort()).toEqual(pages.map((f) => `docs/${f}`).sort())
    for (const [name, text] of files) expect(text, name).not.toContain('{{@')
    expect(files.get('docs/upgrading-to-v1.md')).toContain(`upgrade --to ${RELEASES[0]} --exact`)
    expect(files.get('docs/guides/forms.md')).toBe(readFileSync(join(DOCS, 'guides/forms.md'), 'utf8'))
  })

  it('is left out by the search engines and open to everybody else', () => {
    // The longest pattern that matches wins, `*` is any text and `$` the end (RFC 9309).
    const isOpen = (agent: string, path: string): boolean => {
      const rule = ROBOTS.find((r) => r.userAgent === agent) ?? ROBOTS.find((r) => r.userAgent === '*')!
      const longest = (patterns: string[] = []): number =>
        Math.max(-1, ...patterns.filter((p) => new RegExp(`^${p.replace(/[.?+]/g, '\\$&').replaceAll('*', '.*')}`).test(path)).map((p) => p.length))

      return longest(rule.allow) >= longest(rule.disallow)
    }
    for (const engine of ['Googlebot', 'Bingbot', 'Yandex']) {
      expect(isOpen(engine, '/docs/form.md')).toBe(false)
      expect(isOpen(engine, '/docs/guides/forms.md')).toBe(false)
      for (const page of ['/', '/docs/form', '/docs/form/', '/blog/a-post', '/llms.txt']) expect(isOpen(engine, page), `${engine} ${page}`).toBe(true)
    }
    for (const assistant of ['Claude-User', 'ChatGPT-User']) expect(isOpen(assistant, '/docs/form.md')).toBe(true)
  })

  it('is written once, by the build for the browser', () => {
    expect(emitted(true).size).toBe(0)
  })
})
