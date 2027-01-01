// Discovery of the kotlinc install's jars (kotlin-home.ts) — what decides
// whether the warm compiler daemon can start at all. When it cannot, every
// Kotlin check spawns its own cold JVM (seconds each instead of ~80 ms) and
// the suite still passes, so a broken discovery shows up only as a slow run.
// These specs build each real install layout as fake directories, so they run
// everywhere, with or without a kotlinc.

import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findKotlinLib, kotlinInstallVersion, kotlinLibNotFound, kotlinVersionMismatch } from '../kotlin-home'

let root = ''

function file(path: string, text = ''): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}

function jars(lib: string): string {
  file(join(lib, 'kotlin-compiler.jar'))
  file(join(lib, 'kotlin-stdlib.jar'))
  return lib
}

function script(path: string, text: string): string {
  file(path, text)
  chmodSync(path, 0o755)
  return path
}

beforeAll(() => {
  // Real path: macOS's tmpdir is behind the /var -> /private/var link, and the
  // search reports resolved paths.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-kotlin-home-')))
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('findKotlinLib — install layouts', () => {
  it('Homebrew: <prefix>/bin/kotlinc links to a <cellar>/bin wrapper, the jars are in <cellar>/libexec/lib', () => {
    const cellar = join(root, 'brew', 'Cellar', 'kotlin', '9.9.9')
    const lib = jars(join(cellar, 'libexec', 'lib'))
    script(join(cellar, 'libexec', 'bin', 'kotlinc'), '#!/bin/sh\n')
    // Homebrew's wrapper, verbatim in shape: it execs the real launcher under libexec.
    const wrapper = script(
      join(cellar, 'bin', 'kotlinc'),
      `#!/bin/bash\nJAVA_HOME="\${JAVA_HOME:-/x/openjdk}" exec "${cellar}/libexec/bin/kotlinc"  "$@"\n`,
    )
    const onPath = join(root, 'brew', 'bin', 'kotlinc')
    mkdirSync(join(root, 'brew', 'bin'), { recursive: true })
    symlinkSync(wrapper, onPath)

    expect(findKotlinLib({ kotlinHome: undefined, kotlinc: onPath }).lib).toBe(lib)
  })

  it('Homebrew, found through PATH exactly as the daemon finds it', () => {
    const prev = process.env.PATH
    process.env.PATH = join(root, 'brew', 'bin')
    try {
      const search = findKotlinLib({ kotlinHome: undefined })
      expect(search.kotlinc).toBe(join(root, 'brew', 'bin', 'kotlinc'))
      expect(search.lib).toBe(join(root, 'brew', 'Cellar', 'kotlin', '9.9.9', 'libexec', 'lib'))
    } finally {
      process.env.PATH = prev
    }
  })

  it('distribution zip (and the CI runner): <home>/bin/kotlinc beside <home>/lib', () => {
    const home = join(root, 'zip', 'kotlinc')
    const lib = jars(join(home, 'lib'))
    const kotlinc = script(join(home, 'bin', 'kotlinc'), '#!/usr/bin/env bash\n# launcher\n')

    expect(findKotlinLib({ kotlinHome: undefined, kotlinc }).lib).toBe(lib)
  })

  it('a hand-written shim elsewhere on PATH that execs <home>/bin/kotlinc', () => {
    const home = join(root, 'sdk', 'kotlin', 'current')
    const lib = jars(join(home, 'lib'))
    script(join(home, 'bin', 'kotlinc'), '#!/bin/sh\n')
    const shim = script(join(root, 'shims', 'kotlinc'), `#!/bin/sh\nexec ${home}/bin/kotlinc "$@"\n`)

    expect(findKotlinLib({ kotlinHome: undefined, kotlinc: shim }).lib).toBe(lib)
  })

  it('KOTLIN_HOME wins over the kotlinc on PATH', () => {
    const home = join(root, 'explicit')
    const lib = jars(join(home, 'lib'))
    const kotlinc = join(root, 'zip', 'kotlinc', 'bin', 'kotlinc')

    expect(findKotlinLib({ kotlinHome: home, kotlinc }).lib).toBe(lib)
  })

  it('a lib/ without the stdlib is not an install', () => {
    const home = join(root, 'half')
    file(join(home, 'lib', 'kotlin-compiler.jar'))
    const kotlinc = script(join(home, 'bin', 'kotlinc'), '#!/bin/sh\n')

    expect(findKotlinLib({ kotlinHome: undefined, kotlinc }).lib).toBeNull()
  })
})

describe('kotlinLibNotFound — the one line printed when the daemon cannot start', () => {
  it('names the jars, every directory searched, KOTLIN_HOME and the kotlinc it started from', () => {
    const search = findKotlinLib({ kotlinHome: '/nonexistent/kotlin-home', kotlinc: '/nonexistent/bin/kotlinc' })
    expect(search.lib).toBeNull()
    const message = kotlinLibNotFound(search)

    expect(message).not.toContain('\n')
    expect(message).toContain('kotlin-compiler.jar')
    expect(message).toContain('/nonexistent/kotlin-home/lib')
    expect(message).toContain('/nonexistent/lib')
    expect(message).toContain('/nonexistent/libexec/lib')
    expect(message).toContain('KOTLIN_HOME=/nonexistent/kotlin-home')
    expect(message).toContain('kotlinc on PATH: /nonexistent/bin/kotlinc')
    expect(message).toMatch(/set KOTLIN_HOME to /)
  })

  it('says so when there was nothing to search', () => {
    const message = kotlinLibNotFound(findKotlinLib({ kotlinHome: undefined, kotlinc: null }))

    expect(message).toContain('(no candidate directory)')
    expect(message).toContain('KOTLIN_HOME=(unset)')
    expect(message).toContain('kotlinc on PATH: (none)')
  })
})

describe('kotlinVersionMismatch — jars from another Kotlin than the verdict key', () => {
  // KOTLIN_HOME wins over PATH, so the daemon's jars can come from a Kotlin
  // other than the `kotlinc -version` that keys the verdict cache.
  const install = (name: string, build: string | null): string => {
    const lib = jars(join(root, 'versions', name, 'lib'))
    if (build !== null) file(join(root, 'versions', name, 'build.txt'), build)
    return lib
  }

  it('reads the install version from build.txt beside lib/ (zip and Homebrew libexec layout)', () => {
    expect(kotlinInstallVersion(install('zip', '2.3.21-release-298'))).toBe('2.3.21')
  })

  it('refuses jars whose version differs from kotlinc, naming both versions and the fix', () => {
    const lib = install('old', '2.1.0-release-1')
    const why = kotlinVersionMismatch(lib, 'info: kotlinc-jvm 2.3.21 (JRE 27)')
    expect(why).toContain('2.1.0')
    expect(why).toContain('2.3.21')
    expect(why).toContain(lib)
    expect(why).toContain('KOTLIN_HOME')
  })

  it('accepts the same version, and cannot compare without a build.txt or a version', () => {
    expect(kotlinVersionMismatch(install('same', '2.3.21-release-298'), 'info: kotlinc-jvm 2.3.21 (JRE 27)')).toBeNull()
    expect(kotlinVersionMismatch(install('nobuild', null), 'info: kotlinc-jvm 2.3.21 (JRE 27)')).toBeNull()
    expect(kotlinVersionMismatch(install('same', '2.3.21-release-298'), 'v')).toBeNull()
  })
})
