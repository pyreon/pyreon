/**
 * The not-found page of a static app that declares `hydrate = 'islands'`: its file starts no app. When a static host
 * answers the app's dynamic `'spa'` addresses with the same file, it starts the app, which shows the page of the address.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import { afterAll, expect, it, vi } from 'vitest'
import { buildRouteStylesFixture } from './fixture-route-styles/build'

const scratch = mkdtempSync(join(tmpdir(), 'pyreon-not-found-islands-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

it.each([
  ['the page of missing addresses only', {}, true],
  ["also the shell of a dynamic 'spa' route", { '/item/**': { renderMode: 'spa' as const } }, false],
])('404.html is %s', { timeout: 120_000 }, async (_what, routeRules, islandsOnly) => {
  const dist = mkdtempSync(join(scratch, 'dist-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  allowSecondCopyOfRegistered({ rebind: true })
  await buildRouteStylesFixture(dist, { mode: 'ssg', routeRules }, {}, join(import.meta.dirname, 'fixture-not-found-islands'))
  const html = readFileSync(join(dist, '404.html'), 'utf8')

  expect(html).toContain('Not here')
  expect(html.includes('<meta name="pyreon-hydrate" content="islands">')).toBe(islandsOnly)
})
