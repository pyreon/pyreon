import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Fills in the released version where a docs page writes `{{@version}}`, so a command in the docs never names an old patch.
 * `{{@version:0.60}}` is the newest release of that line, for a chapter about one release. List it before `content()`,
 * which compiles the page.
 *
 * For code blocks only: titles, headings and excerpts are read from the file itself. `page-markdown.ts` does the same for
 * the Markdown a reader copies.
 */
const PAGE = /\/src\/content\/docs\/.+\.md$/
const PLACEHOLDER = /\{\{@version(?::(\d+\.\d+))?\}\}/g

/** The changelog of the package that the commands run (`npx @pyreon/cli@latest`). All packages share one version. */
const CHANGELOG = resolve(import.meta.dirname, '../../packages/tools/cli/CHANGELOG.md')

/** The releases in a changelog, newest first. A pre-release is not one: `latest` does not install it. */
export const releasesIn = (changelog: string): string[] => [...changelog.matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]!)

/** The releases of this checkout, newest first. */
export const releases = (): string[] => releasesIn(readFileSync(CHANGELOG, 'utf8'))

/** Throws on a line without a release and on a placeholder it does not know, naming `where`: the marker is never page text. */
export function fillVersions(text: string, known: readonly string[], where: string): string {
  const out = text.replace(PLACEHOLDER, (marker, line: string | undefined) => {
    const version = line === undefined ? known[0] : known.find((release) => release.startsWith(`${line}.`))
    if (version === undefined) throw new Error(`[Pyreon] ${where}: "${marker}" has no release in ${CHANGELOG}.`)

    return version
  })
  if (out.includes('{{@')) throw new Error(`[Pyreon] ${where}: a "{{@" placeholder is malformed. Write {{@version}} or {{@version:0.60}} (docs/vite-plugins/released-version.ts).`)

  return out
}

export default function releasedVersion(known: () => readonly string[] = releases): Plugin {
  return {
    name: 'pyreon-docs-released-version',
    enforce: 'pre',
    transform(code, id) {
      const path = id.split('?')[0]!
      if (!PAGE.test(path) || !code.includes('{{@')) return null

      return { code: fillVersions(code, known(), path.slice(path.indexOf('/src/content/docs/') + 1)), map: null }
    },
  }
}
