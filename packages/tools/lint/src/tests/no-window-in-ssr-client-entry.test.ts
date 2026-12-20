/**
 * #5181: `no-window-in-ssr` skips files whose NAME marks them client-only.
 *
 * A client entry has to read `location` / `document` at top level, and it is
 * never part of the server render, so the rule reported something that could
 * not break. Only the file name counts: an `island(` call or an
 * `@pyreon/server/client` import also appears in code the server renders, so
 * those files are still checked.
 */
import { noWindowInSsr } from '../rules/ssr/no-window-in-ssr'
import { lintFile } from '../runner'
import type { LintConfig } from '../types'
import { isClientOnlyPath } from '../utils/file-roles'

const R = 'pyreon/no-window-in-ssr'
const src = `const path = location.pathname\nconsole.log(path)\n`

function fires(filePath: string, source = src): boolean {
  const cfg: LintConfig = { rules: { [R]: 'error' } }
  return lintFile(filePath, source, [noWindowInSsr], cfg).diagnostics.some((d) => d.ruleId === R)
}

describe('no-window-in-ssr and client-only files (#5181)', () => {
  it('fires in an ordinary source file', () => {
    expect(fires('src/app.ts')).toBe(true)
  })

  it.each([
    'src/entry-client.ts',
    'entry-client.tsx',
    'src/entry-client/index.ts',
    'src2/main.client.ts',
    'C:\\app\\src\\entry-client.ts',
  ])('does not fire in %s', (filePath) => {
    expect(fires(filePath)).toBe(false)
  })

  // A `-client` suffix says nothing about where a file runs: API, query and
  // database clients are created on the server too (create-zero's
  // `src/lib/query-client.ts` runs per request), so these stay checked.
  it.each([
    'src/boot-client.ts',
    'src/lib/api-client.ts',
    'src/lib/http-client.ts',
    'src/lib/query-client.ts',
    'src/lib/trpc-client.ts',
    'src/server/db-client.ts',
    'src/entry-clientside.ts',
  ])('still fires in %s', (filePath) => {
    expect(fires(filePath)).toBe(true)
  })

  it('a top-level window read in a server-run client module is reported', () => {
    expect(fires('src/lib/api-client.ts', "export const BASE = window.location.origin + '/api'\n")).toBe(true)
  })

  it('still fires in a file that only imports from @pyreon/server/client or declares an island', () => {
    const islandSource = `import { island } from '@pyreon/server/client'\nexport const C = island(() => import('./C'), { name: 'C' })\n${src}`
    expect(fires('src/islands.ts', islandSource)).toBe(true)
  })

  it('isClientOnlyPath does not match names that merely contain "client"', () => {
    expect(isClientOnlyPath('src/clients.ts')).toBe(false)
    expect(isClientOnlyPath('src/client-list.tsx')).toBe(false)
    expect(isClientOnlyPath('src/api/client/index.ts')).toBe(false)
  })
})
