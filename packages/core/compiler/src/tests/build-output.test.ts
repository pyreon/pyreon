/**
 * `lib/` beside a package.json is build output; `src/lib/` is an app's own code
 * (#5368). Every audit walks the same project, which has both.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findContentConfigs } from '../content-audit'
import { isBuildOutput } from '../build-output'
import { auditIslands } from '../island-audit'
import { generateContext } from '../project-scanner'
import { auditSsg } from '../ssg-audit'
import { auditTestEnvironment } from '../test-audit'

const ISLAND =
  "import { island } from '@pyreon/server/client'\n" +
  "export const W = island(() => import('./w'), { name: 'NAME', hydrate: 'load' })\n"

const COMPONENT = 'export function NAME() {\n  return <p>hi</p>\n}\n'
let root: string

const write = (file: string, body: string): void => {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
}

/** The same file as source (`src/lib/`) and as output (`lib/`), with a different name in each. */
const both = (file: string, body: string): void => {
  write(`packages/app/src/lib/${file}`, body.replace('NAME', 'Source'))
  write(`packages/app/lib/${file}`, body.replace('NAME', 'Output'))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-build-output-'))
  write('package.json', '{ "name": "root", "workspaces": ["packages/*"] }')
  write('packages/app/package.json', '{ "name": "app" }')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('audits read src/lib/ and skip a built lib/', () => {
  it('islands', () => {
    both('widget.tsx', ISLAND)
    expect(auditIslands(root).summary.islandsDeclared).toBe(1)
  })

  it('ssg routes', () => {
    both('routes/[id].tsx', COMPONENT)
    expect(auditSsg(root).summary.dynamicRoutes).toBe(1)
  })

  it('test files', () => {
    both('a.test.ts', 'export {}\n')
    expect(auditTestEnvironment(root).totalScanned).toBe(1)
  })

  it('content configs', () => {
    both('content.config.ts', 'export default {}\n')
    expect(findContentConfigs(root).map((f) => f.replace(root, '').replaceAll('\\', '/'))).toEqual([
      '/packages/app/src/lib/content.config.ts',
    ])
  })

  it('the project scanner, for build/ as well', () => {
    both('card.tsx', COMPONENT)
    write('packages/app/src/build/step.tsx', COMPONENT.replace('NAME', 'BuildSource'))
    write('packages/app/build/step.tsx', COMPONENT.replace('NAME', 'BuildOutput'))
    const names = generateContext(root).components.map((c) => c.name)
    expect(names.sort()).toEqual(['BuildSource', 'Source'])
  })

  it('beside a src/package.json that only sets how Node loads the folder', () => {
    write('packages/app/src/package.json', '{ "type": "module" }')
    both('widget.tsx', ISLAND)
    expect(auditIslands(root).summary.islandsDeclared).toBe(1)
  })
})

it.each([
  ['{ "name": "app" }', true],
  ['{ "private": true, "workspaces": ["packages/*"] }', true],
  ['{ "devDependencies": { "typescript": "^6" } }', true],
  ['not JSON', true],
  ['{ "type": "module" }', false],
  ['{ "private": true, "sideEffects": false, "type": "commonjs" }', false],
])('lib/ beside a package.json of %s is build output: %s', (manifest, expected) => {
  write('package.json', manifest)
  expect(isBuildOutput(root, 'lib', ['lib', 'package.json'])).toBe(expected)
  expect(isBuildOutput(root, 'routes', ['package.json', 'routes'])).toBe(false)
})
