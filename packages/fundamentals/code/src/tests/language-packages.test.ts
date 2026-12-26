import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getAvailableLanguages } from '../languages'

// A language that is registered from the start has to work after `bun add @pyreon/code`, so the package
// that holds its grammar comes along as a dependency. The languages behind `languages-all` are chosen by
// the app, and so are their packages: optional peers. Both lists are read from the source, so a language
// that moves from one file to the other fails here until its package moves too.
const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8')

const pkg = JSON.parse(read('../../package.json')) as {
  dependencies: Record<string, string>
  peerDependencies: Record<string, string>
  peerDependenciesMeta: Record<string, { optional?: boolean }>
}

/** The packages a module loads with `import()`, comments left out. */
function loadedPackages(path: string): string[] {
  const code = read(path).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
  const names = [...code.matchAll(/import\('(@[\w.-]+\/[\w.-]+|[a-z][\w.-]*)/g)].map((match) => match[1]!)

  return [...new Set(names)]
}

describe('the packages behind the languages', () => {
  const fromTheStart = loadedPackages('../languages.ts')
  const behindAll = loadedPackages('../languages-all.ts')

  it('finds the packages in both files', () => {
    expect(fromTheStart).toContain('@codemirror/lang-javascript')
    expect(behindAll).toContain('@codemirror/lang-python')
    expect(getAvailableLanguages()).toContain('typescript')
  })

  it.each(fromTheStart)('%s comes with the package', (name) => {
    expect(Object.keys(pkg.dependencies)).toContain(name)
    expect(Object.keys(pkg.peerDependencies)).not.toContain(name)
  })

  it.each(behindAll)('%s is the choice of the app', (name) => {
    expect(Object.keys(pkg.dependencies)).not.toContain(name)
    expect(Object.keys(pkg.peerDependencies)).toContain(name)
    expect(pkg.peerDependenciesMeta[name]?.optional).toBe(true)
  })
})
