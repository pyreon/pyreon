import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every entry has to load after `bun add -d @pyreon/testing`, so a package of someone else that a source
// file imports comes along as a dependency. `vitest` is the exception: it is the program that runs the
// entry. The `@pyreon/*` peers belong to the entry with their name (`/router`, `/query`), which a test
// imports only when the app has that package.
const SRC = join(import.meta.dirname, '..')

const pkg = JSON.parse(readFileSync(join(SRC, '../package.json'), 'utf8')) as {
  dependencies: Record<string, string>
  peerDependencies: Record<string, string>
}

/** The packages a source file imports, comments and Pyreon's own packages left out. */
function importedPackages(file: string): string[] {
  const code = readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
  const names = [...code.matchAll(/\bfrom '(@[\w.-]+\/[\w.-]+|[a-z][\w.-]*)/g)].map((match) => match[1]!)

  return names.filter((name) => !name.startsWith('@pyreon/') && name !== 'vitest')
}

const files = readdirSync(SRC).filter((file) => file.endsWith('.ts') && file !== 'manifest.ts')
const imported = [...new Set(files.flatMap(importedPackages))]

describe('the packages the entries import', () => {
  it('finds them in the source', () => {
    expect(importedPackages('matchers.ts')).toContain('@testing-library/jest-dom')
    expect(importedPackages('vitest.ts')).toContain('@testing-library/jest-dom')
    expect(imported).toContain('@testing-library/dom')
  })

  it.each(imported)('%s comes with the package', (name) => {
    expect(Object.keys(pkg.dependencies)).toContain(name)
    expect(Object.keys(pkg.peerDependencies)).not.toContain(name)
  })
})
