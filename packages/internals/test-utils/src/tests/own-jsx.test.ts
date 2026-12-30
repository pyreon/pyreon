/**
 * `scripts/own-jsx.mjs`: the JSX of our own packages, compiled with our own compiler. The build of a package on the list
 * and the tests (`@pyreon/vitest-config`) take the same plugin from there.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ownJsx, packagesWithOwnJsx, readCompiler, usesOwnJsx } from '../../../../../scripts/own-jsx.mjs'

const REPO = resolve(import.meta.dirname, '../../../../..')
const CONFIG = "import { ownJsx } from '../../../scripts/own-jsx.mjs'\nexport default { build: { plugins: [ownJsx()] } }\n"

let root: string

const write = (path: string, text: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), text)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-own-jsx-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the plugin', () => {
  it('makes a prop live and keeps the JSX: no template, so one file works in the browser and on the server', async () => {
    const source = "export const Row = (props: { class?: string }) => <div class={props.class ?? 'row'}>{props.children}</div>\n"
    const { code, map } = await ownJsx().transform.handler(source, 'row.tsx')
    expect(code).toContain("<div class={() => props.class ?? 'row'}>")
    expect(code).not.toContain('_tpl')
    expect(map?.mappings).toBeTruthy()
  })

  it('looks at .tsx files only, before other plugins', () => {
    const { enforce, transform } = ownJsx()
    expect(enforce).toBe('pre')
    expect(['a.tsx', 'a.ts', 'a.tsx.md'].filter((id) => transform.filter.id.test(id))).toEqual(['a.tsx'])
  })

  it('has the version of the compiler in its name, because Vitest knows a cached file by the names of the plugins', () => {
    const { version } = readCompiler()
    expect(version).toMatch(/^[0-9a-f]{12}$/)
    expect(ownJsx().name).toBe(`pyreon:own-jsx@${version}`)
    expect(readCompiler().version).toBe(version)
  })
})

describe('the list', () => {
  it('is every package whose build has the plugin', () => {
    write('packages/core/one/vl-tools.config.mjs', CONFIG)
    write('packages/zero/two/vl-tools.config.mjs', '// not ownJsx()\n/* nor\nownJsx() */ export default { build: { splitting: true } }\n')
    write('packages/zero/three/package.json', '{}')
    write('packages/zero/four/vl-tools.config.mjs', CONFIG)
    expect(packagesWithOwnJsx(root).map((folder) => basename(folder))).toEqual(['one', 'four'])
    expect(usesOwnJsx(join(root, 'packages/zero/three'))).toBe(false)
  })

  it('has the packages of this repository that follow a signal in their props', () => {
    const names = packagesWithOwnJsx(REPO).map((folder) => basename(folder))
    expect(names).toEqual(expect.arrayContaining(['code', 'command', 'flow', 'rich-text', 'toast', 'upload', 'zero-content']))
  })

  it('is written down as a dependency, so that a change of the compiler runs the tests of these packages', async () => {
    for (const folder of packagesWithOwnJsx(REPO)) {
      const { default: manifest } = await import(join(folder, 'package.json'), { with: { type: 'json' } })
      expect({ [manifest.name]: manifest.devDependencies['@pyreon/compiler'] }).toEqual({ [manifest.name]: 'workspace:*' })
    }
  })
})
