import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ANDROID_PAIRS,
  compareSets,
  declaredPyreonDeps,
  IOS_PAIRS,
  missingPairPaths,
  packagesInGradle,
  packagesInWiring,
} from '../../../../../scripts/check-native-srcdirs-drift'

/**
 * The gate compares an example's hardcoded Gradle `srcDir`s against what
 * `pyreon-native wire` resolves. Its pure halves had no tests at all, and the
 * one that matters most is the discrimination added after the gate misfired in
 * an under-installed worktree: `wireApp` resolves through node_modules, so a
 * missing install makes it return a subset, and the drift report then inverts —
 * "the app no longer declares these; drop the srcDir" is the exact opposite of
 * the truth, and following it would delete working wiring.
 */
describe('packagesInGradle', () => {
  it('extracts feature packages and skips the two base runtimes', () => {
    const gradle = `
      srcDir("../../../packages/native/runtime-kotlin/src/main/kotlin")
      srcDir("../../../packages/native/router-kotlin/src/main/kotlin")
      srcDir("../../../packages/fundamentals/form/native/kotlin")
      srcDir("../../../packages/core/sized-map/native/kotlin")
    `
    expect([...packagesInGradle(gradle)].sort()).toEqual(['form', 'sized-map'])
  })

  it('reads directories.add, the form the examples use since AGP 9 deprecated srcDir (#4946)', () => {
    const gradle = `
      directories.add("../../../../packages/native/runtime-kotlin/src/main/kotlin")
      directories.add("../../../../packages/fundamentals/hooks/native/kotlin")
      directories.add("../../../../packages/fundamentals/hooks/native/kotlin-background")
      srcDir("../../../../packages/fundamentals/toast/native/kotlin")
    `
    expect([...packagesInGradle(gradle)].sort()).toEqual(['hooks', 'toast'])
  })
})

describe('packagesInWiring', () => {
  it('reads the package name out of a resolved node_modules path', () => {
    expect(
      [...packagesInWiring(['/x/node_modules/@pyreon/toast/native/kotlin'])],
    ).toEqual(['toast'])
  })
})

describe('compareSets', () => {
  it('is null when the two agree', () => {
    expect(compareSets('e', new Set(['a']), new Set(['a']))).toBeNull()
  })

  it('reports both directions, sorted', () => {
    const f = compareSets('e', new Set(['b', 'extra']), new Set(['b', 'missing']))
    expect(f?.missingFromGradle).toEqual(['missing'])
    expect(f?.extraInGradle).toEqual(['extra'])
  })

  it('names the file it compared, so an iOS finding does not point at Gradle', () => {
    expect(compareSets('e', new Set(), new Set(['a']))?.file).toBe('build.gradle.kts')
    expect(compareSets('e', new Set(), new Set(['a']), 'project.yml')?.file).toBe('project.yml')
  })
})

describe('declaredPyreonDeps', () => {
  const write = (contents: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-srcdirs-'))
    const p = join(dir, 'package.json')
    writeFileSync(p, contents)
    return p
  }

  it('counts the @pyreon/* dependencies and devDependencies wire starts from', () => {
    const p = write(
      JSON.stringify({
        dependencies: { '@pyreon/form': '*', '@pyreon/toast': '*', zod: '^3' },
        devDependencies: { '@pyreon/tsconfig': '*', vitest: '*' },
      }),
    )
    expect(declaredPyreonDeps(p)).toBe(3)
  })

  it('returns 0 rather than throwing on unreadable or malformed input', () => {
    // The count only decides which MESSAGE to print, so a parse failure must
    // degrade to the ordinary drift report, never take the gate down.
    expect(declaredPyreonDeps('/definitely/not/here/package.json')).toBe(0)
    expect(declaredPyreonDeps(write('{ not json'))).toBe(0)
  })

  it('returns 0 when there are no dependencies at all', () => {
    expect(declaredPyreonDeps(write(JSON.stringify({ name: 'x' })))).toBe(0)
  })
})

describe('pair paths must exist (a missing one fails, it is never skipped)', () => {
  it('names every missing host or shared path', () => {
    const pairs = [
      { host: 'a-ios/project.yml', shared: 'a' },
      { host: 'b-ios/project.yml', shared: 'b-renamed' },
    ]
    const present = new Set(['a-ios/project.yml', 'a', 'b-ios/project.yml'])
    expect(missingPairPaths(pairs, (rel) => present.has(rel))).toEqual(['b-renamed'])
  })

  it('every pair the real gate compares exists in this checkout', () => {
    const examples = join(import.meta.dirname, '../../../../../examples')
    const pairs = [...ANDROID_PAIRS, ...IOS_PAIRS]
    expect(pairs.length).toBeGreaterThanOrEqual(5)
    expect(missingPairPaths(pairs, (rel) => existsSync(join(examples, rel)))).toEqual([])
  })
})
