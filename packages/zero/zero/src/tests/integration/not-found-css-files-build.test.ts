/**
 * With `ssg: { cssMode: 'asset' }` the not-found page links the CSS of its components from a file, as every page does.
 * It has no inline style, so a policy with `style-src 'self'` takes it.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { buildRouteStylesFixture } from './fixture-route-styles/build'

const ROOT = resolve(import.meta.dirname, '.tmp-fixture-not-found-css-files')

const styledPage = (color: string, text: string): string => `import { styled } from '@pyreon/styler'

const Title = styled('h1')\`color: ${color};\`

export default function Page() {
  return <main><Title>${text}</Title></main>
}
`

beforeAll(async () => {
  rmSync(ROOT, { recursive: true, force: true })
  cpSync(resolve(import.meta.dirname, 'fixture-not-found-islands'), ROOT, { recursive: true })
  rmSync(join(ROOT, 'src/routes/item'), { recursive: true })
  writeFileSync(join(ROOT, 'src/routes/index.tsx'), styledPage('rgb(1, 2, 3)', 'Home'))
  writeFileSync(join(ROOT, 'src/routes/_404.tsx'), styledPage('rgb(4, 5, 6)', 'Not here'))
  // The styler is no dependency of zero.
  mkdirSync(join(ROOT, 'node_modules/@pyreon'), { recursive: true })
  symlinkSync(resolve(import.meta.dirname, '../../../../../ui-system/styler'), join(ROOT, 'node_modules/@pyreon/styler'))
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  allowSecondCopyOfRegistered({ rebind: true })
  await buildRouteStylesFixture(join(ROOT, 'dist'), { mode: 'ssg', ssg: { cssMode: 'asset' } }, {}, ROOT)
}, 120_000)

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(ROOT, { recursive: true, force: true })
})

it.each([
  ['index.html', 'Home', /rgb\(1, ?2, ?3\)/],
  ['404.html', 'Not here', /rgb\(4, ?5, ?6\)/],
])('%s has its rules in a file', (file, text, rule) => {
  const html = readFileSync(join(ROOT, 'dist', file), 'utf8')
  const [, href] = /<link rel="stylesheet"[^>]* href="(\/assets\/pyreon-ssg\.[^"]+\.css)">/.exec(html) ?? []

  expect(html).toContain(text)
  expect(html).not.toContain('<style')
  expect(href, `${file} links no file with the rules`).toBeDefined()
  expect(readFileSync(join(ROOT, 'dist', href as string), 'utf8')).toMatch(rule)
})
