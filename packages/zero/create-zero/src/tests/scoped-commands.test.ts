/**
 * Every command shown to a user names the npm package. `create-zero` and
 * `create-pyreon-app` are bin names of `@pyreon/create-zero`, not packages of
 * ours, so `bunx <bin name>` would not run this scaffolder.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateNetlifyToml } from '../adapters'
import { helpText } from '../args'

const PKG = join(import.meta.dirname, '../..')

const UNSCOPED =
  /create-pyreon-app|\b(?:bunx|npx|dlx) +create-|\b(?:create|init) +(?:zero|multiplatform)\b/

describe('commands shown to users', () => {
  it('uses the scoped package in every help line that is a command', () => {
    const commands = helpText()
      .split('\n')
      .filter((line) => /^Usage:|^ +npm |^ +\S.* my-/.test(line))
    expect(commands).toHaveLength(7)
    for (const line of commands) expect(line).toMatch(/(bun|npm) create @pyreon\/zero/)
  })

  it('never shows a bare bin name in a template, a generated header, the README or the description', () => {
    const files = readdirSync(join(PKG, 'templates'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(tsx?|md|json|toml|html|css)$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
    expect(files.length).toBeGreaterThan(50)
    const texts = new Map(
      [...files, join(PKG, 'README.md')].map((file) => [file, readFileSync(file, 'utf8')]),
    )
    texts.set('netlify.toml', generateNetlifyToml('ssr-stream'))
    const { description } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
      description: string
    }
    texts.set('package.json description', description)
    expect([...texts].filter(([, text]) => UNSCOPED.test(text)).map(([file]) => file)).toEqual([])
  })

  it('names the prop of `<Link>` as the router does: `to`', () => {
    const dirs = ['src', 'templates'].map((dir) => join(PKG, dir))
    const files = dirs
      .flatMap((dir) => readdirSync(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && /\.(tsx?|md)$/.test(entry.name) && !entry.parentPath.includes('tests'))
      .map((entry) => join(entry.parentPath, entry.name))
    expect(files.length).toBeGreaterThan(50)
    const old = [...files, join(PKG, 'README.md')].filter((file) => /<Link\s+href/.test(readFileSync(file, 'utf8')))
    expect(old).toEqual([])
    expect(helpText()).toContain('<Link to>')
  })
})
