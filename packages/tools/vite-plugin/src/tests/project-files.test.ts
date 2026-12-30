import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dependencyMatches, dependencyNames, findInDependencies, noteDoubts, packageDir, readPackageJson, treeMatches } from '../project-files'

// A wrong "no" of these searches leaves code out of an app that needs it, so
// each doubt has a test that it answers `true`, and each `false` a test that
// the text was really outside of what the search looks at.

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-project-files-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** Write files under the project: `path → text`, an object as JSON. */
function write(files: Record<string, string | object>): void {
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content))
  }
}

const NEEDLE = /\bneedle\b/

describe('treeMatches', () => {
  it('finds a source file at any depth, in every source extension', () => {
    for (const extension of ['ts', 'tsx', 'js', 'jsx', 'mts', 'cjs']) {
      write({ [`${extension}/a/b/file.${extension}`]: 'needle()' })

      expect(treeMatches(join(root, extension), NEEDLE)).toBe(true)
    }
  })

  it('answers false for a tree without the text, and for a directory that is not there', () => {
    write({ 'src/a.ts': 'hay', 'src/b/c.tsx': 'needles' })

    expect(treeMatches(join(root, 'src'), NEEDLE)).toBe(false)
    expect(treeMatches(join(root, 'nowhere'), NEEDLE)).toBe(false)
  })

  it('does not look into tests, other files, node_modules, dot directories and skipped directories', () => {
    write({
      'a.test.ts': 'needle',
      'b.spec.tsx': 'needle',
      'readme.md': 'needle',
      'style.css': 'needle',
      'node_modules/x/index.js': 'needle',
      '.cache/x.js': 'needle',
      'dist/x.js': 'needle',
      'src/dist/x.js': 'hay',
    })

    expect(treeMatches(root, NEEDLE, [join(root, 'dist')])).toBe(false)
    // The skipped directory is the one named, not every directory of that name.
    expect(treeMatches(root, NEEDLE)).toBe(true)
  })

  it('gives a function the text and the name of each file', () => {
    write({ 'src/one.ts': 'first', 'src/deep/two.ts': 'second' })
    const asked: string[] = []

    const found = treeMatches(root, (source, file) => {
      asked.push(`${file}: ${source}`)

      return false
    })

    expect(found).toBe(false)
    expect(asked.sort()).toEqual(['one.ts: first', 'two.ts: second'])
  })

  it('answers true for a link, which it does not follow, except to a text file', () => {
    write({ 'docs/readme.md': 'hay', 'src/a.ts': 'hay', 'outside/b.ts': 'hay' })
    symlinkSync(join(root, 'docs/readme.md'), join(root, 'src/readme.md'))

    expect(treeMatches(join(root, 'src'), NEEDLE)).toBe(false)

    symlinkSync(join(root, 'outside'), join(root, 'src/linked'))

    expect(treeMatches(join(root, 'src'), NEEDLE)).toBe(true)
  })

  it('goes on after a doubt when somebody takes note of it', () => {
    write({ 'src/a.ts': 'hay', 'src/deep/b.ts': 'hay', 'outside/c.ts': 'hay' })
    symlinkSync(join(root, 'outside'), join(root, 'src/linked'))
    const doubts: string[] = []
    const search = (pattern: RegExp | (() => boolean)) => treeMatches(join(root, 'src'), pattern, [], noteDoubts(root, doubts))

    expect(search(NEEDLE)).toBe(false)
    expect(doubts.splice(0)).toEqual(['src/linked is a link, and the search does not follow links'])
    expect(
      search(() => {
        throw new Error('cannot be parsed')
      }),
    ).toBe(false)
    expect(doubts.splice(0).sort()).toEqual(['src/a.ts cannot be read', 'src/deep/b.ts cannot be read', 'src/linked is a link, and the search does not follow links'])
    expect(treeMatches(join(root, 'src/a.ts'), NEEDLE, [], noteDoubts(join(root, 'src/a.ts'), doubts))).toBe(false)
    expect(doubts.splice(0)).toEqual(['the folder of the app cannot be read'])

    // A match behind a doubt is still found.
    write({ 'src/z/found.ts': 'needle' })
    expect(search(NEEDLE)).toBe(true)
  })

  it('answers true when it cannot read what it was given', () => {
    write({ 'file.ts': 'hay' })

    expect(treeMatches(join(root, 'file.ts'), NEEDLE)).toBe(true)
    expect(
      treeMatches(root, () => {
        throw new Error('cannot be parsed')
      }),
    ).toBe(true)
  })
})

describe('readPackageJson and dependencyNames', () => {
  it('names the packages of all four kinds of dependencies', () => {
    write({
      'package.json': {
        dependencies: { a: '1' },
        devDependencies: { b: '1' },
        peerDependencies: { c: '1' },
        optionalDependencies: { d: '1' },
      },
    })

    expect(dependencyNames(readPackageJson(root)!)).toEqual(['a', 'b', 'c', 'd'])
    expect(dependencyNames({})).toEqual([])
  })

  it('gives null for a package.json that is missing or broken', () => {
    write({ 'broken/package.json': '{ "name": ' })

    expect(readPackageJson(root)).toBeNull()
    expect(readPackageJson(join(root, 'broken'))).toBeNull()
  })
})

describe('packageDir', () => {
  it('takes the nearest installed copy, then the one of a parent directory', () => {
    write({
      'node_modules/lib/package.json': {},
      'node_modules/other/package.json': {},
      'app/node_modules/lib/package.json': {},
      'app/src/a.ts': '',
    })
    const from = join(root, 'app/src')

    expect(packageDir('lib', from)).toBe(join(root, 'app/node_modules/lib'))
    expect(packageDir('other', from)).toBe(join(root, 'node_modules/other'))
    expect(packageDir('pyreon-is-not-installed', from)).toBeNull()
  })

  it('gives the real directory of a linked package', () => {
    write({ 'store/lib/package.json': {}, 'app/node_modules/.keep': '' })
    symlinkSync(join(root, 'store/lib'), join(root, 'app/node_modules/lib'))

    expect(packageDir('lib', join(root, 'app'))).toBe(join(root, 'store/lib'))
  })
})

describe('findInDependencies', () => {
  it('tells of a dependency that is not installed, but not of one that need not be', () => {
    write({
      'package.json': {
        dependencies: { 'pyreon-is-missing': '1', 'pyreon-not-for-this-system': '1' },
        optionalDependencies: { 'pyreon-not-for-this-system': '1' },
        peerDependencies: { 'pyreon-is-not-used': '1' },
      },
    })
    const found: (string | null)[] = []

    findInDependencies(root, () => false, (each) => {
      found.push(each && each.dir)

      return false
    })

    expect(found).toEqual([root, null])
  })

  it('names the shortest way to a package', () => {
    write({
      'package.json': { dependencies: { long: '1', short: '1' } },
      'node_modules/long/package.json': { dependencies: { between: '1' } },
      'node_modules/between/package.json': { dependencies: { target: '1' } },
      'node_modules/short/package.json': { dependencies: { target: '1' } },
      'node_modules/target/package.json': {},
    })
    const ways: string[] = []

    findInDependencies(root, () => false, (found) => {
      ways.push(found!.way.join(' > '))

      return false
    })

    expect(ways).toEqual(['', 'long', 'short', 'long > between', 'short > target'])
  })
})

describe('dependencyMatches', () => {
  const PROVIDERS = ['provider']

  it('finds the text in a dependency that uses a provider', () => {
    write({
      'package.json': { dependencies: { kit: '1' } },
      'node_modules/kit/package.json': { peerDependencies: { provider: '1' } },
      'node_modules/kit/lib/index.js': 'needle()',
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(true)
    expect(dependencyMatches(root, PROVIDERS, /\bsomething else\b/)).toBe(false)
  })

  it('follows such a dependency to its own dependencies, from where they are installed', () => {
    write({
      'package.json': { dependencies: { kit: '1' } },
      'node_modules/kit/package.json': { dependencies: { provider: '1', inner: '1' } },
      'node_modules/kit/index.js': 'hay',
      'node_modules/kit/node_modules/inner/package.json': { dependencies: { provider: '1' } },
      'node_modules/kit/node_modules/inner/index.js': 'needle()',
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(true)
  })

  it('goes through a package that does not use a provider itself', () => {
    write({
      'package.json': { dependencies: { plain: '1' } },
      'node_modules/plain/package.json': { dependencies: { between: '1' } },
      'node_modules/plain/index.js': 'hay',
      'node_modules/between/package.json': { optionalDependencies: { kit: '1' } },
      'node_modules/kit/package.json': { peerDependencies: { provider: '1' } },
      'node_modules/kit/index.js': 'needle()',
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(true)
  })

  it('follows the devDependencies of the project, wherever it is, and of a package of the workspace, not those of an installed one', () => {
    const kit = {
      'node_modules/kit/package.json': { peerDependencies: { provider: '1' } },
      'node_modules/kit/index.js': 'needle()',
    }
    write({
      ...kit,
      'app/package.json': { devDependencies: { shared: 'workspace:*' } },
      'node_modules/app/package.json': { devDependencies: { kit: '1' } },
      'shared/package.json': { devDependencies: { kit: '1' } },
      'other/package.json': { dependencies: { installed: '1' } },
      'node_modules/installed/package.json': { devDependencies: { kit: '1' } },
    })
    symlinkSync(join(root, 'shared'), join(root, 'node_modules/shared'))

    expect(dependencyMatches(join(root, 'app'), PROVIDERS, NEEDLE)).toBe(true)
    expect(dependencyMatches(join(root, 'node_modules/app'), PROVIDERS, NEEDLE)).toBe(true)
    expect(dependencyMatches(join(root, 'other'), PROVIDERS, NEEDLE)).toBe(false)
  })

  it('does not look at the project, the providers, nor a package that has nothing to do with them', () => {
    write({
      'package.json': { dependencies: { provider: '1', unrelated: '1' } },
      'index.js': 'needle()',
      'node_modules/provider/package.json': { dependencies: { provider: '1' } },
      'node_modules/provider/index.js': 'needle()',
      'node_modules/unrelated/package.json': {},
      'node_modules/unrelated/index.js': 'needle()',
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(false)
  })

  it('ends for packages that depend on each other', () => {
    write({
      'package.json': { dependencies: { one: '1', two: '1' } },
      'node_modules/one/package.json': { dependencies: { provider: '1', two: '1' } },
      'node_modules/two/package.json': { dependencies: { provider: '1', one: '1' } },
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(false)
  })

  it('goes on after a dependency that is not installed or has no readable package.json', () => {
    write({
      // The last one is looked at first: the two others come after it.
      'package.json': { dependencies: { kit: '1', broken: '1', 'pyreon-is-not-installed': '1' } },
      'node_modules/broken/package.json': '{',
      'node_modules/kit/package.json': { dependencies: { provider: '1' } },
      'node_modules/kit/index.js': 'needle()',
    })

    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(true)
  })

  it('answers false for a directory without a package.json', () => {
    expect(dependencyMatches(root, PROVIDERS, NEEDLE)).toBe(false)
  })
})
