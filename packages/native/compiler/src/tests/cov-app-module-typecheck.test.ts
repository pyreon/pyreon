// Coverage: app-module-typecheck.ts — the parts `app-module-typecheck-env.test.ts` does not reach, all through the
// injected environment (no SDK needed, so they run on every runner):
//
//   - `swiftSourcesIn`: which files of a runtime directory are part of the module (no manifest, no tests, no build
//     output, no hidden or `node_modules` entries, recursive, sorted, a missing directory is no error);
//   - the runtime sources: one whose `import PyreonRuntime` / `import PyreonRouter` must be dropped is COPIED without
//     it, one without such an import is compiled in place;
//   - an emitted file without `import SwiftUI` gets SwiftUI + Foundation prepended, and its module imports dropped;
//   - the diagnostics: an error is attributed to the emitted file by its reported name, an error in a runtime file is
//     an environment error, a plain warning is ignored but the silent-miscompile warning counts, and a failed compile
//     with no attributable line is still a failure (with the driver's text, or a default when there is none).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { _attributeDiagnostics, swiftSourcesIn, typecheckSwiftAppModule, type SwiftRunResult } from '../app-module-typecheck'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cov-app-module-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function tree(name: string, files: Record<string, string>): string {
  const dir = join(root, name)
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel), text)
  }

  return dir
}

const ENV = (run: (c: 'swiftc' | 'xcrun', a: readonly string[], t: number) => SwiftRunResult) => ({
  available: () => true,
  iosSimulatorSdk: () => undefined,
  run,
})

describe('swiftSourcesIn', () => {
  it('collects the shipped .swift files recursively, sorted, and nothing else', () => {
    const dir = tree('runtime', {
      'Sources/B.swift': '',
      'Sources/a/A.swift': '',
      'Sources/notes.md': '',
      'Package.swift': '',
      'Tests/X.swift': '',
      'tests/Y.swift': '',
      'Sources/FooTests.swift': '',
      'Sources/FooTest.swift': '',
      'node_modules/dep/D.swift': '',
      '.build/debug/G.swift': '',
      '.hidden/H.swift': '',
    })
    expect(swiftSourcesIn([dir]).map((p) => p.slice(dir.length + 1))).toEqual(['Sources/B.swift', 'Sources/a/A.swift'])
  })

  it('a directory that does not exist adds nothing, and one listed twice is collected once', () => {
    const dir = tree('twice', { 'One.swift': '' })
    expect(swiftSourcesIn([join(root, 'missing'), dir, dir])).toEqual([join(dir, 'One.swift')])
  })
})

describe('typecheckSwiftAppModule — module assembly', () => {
  it('skips (and runs nothing) when Swift with SwiftUI is not available', () => {
    let ran = false
    const r = typecheckSwiftAppModule([{ name: 'App.tsx', code: '' }], [], {
      available: () => false,
      run: () => ((ran = true), { status: 0 }),
    })
    expect(r).toEqual({ ok: true, skipped: 'the iOS SDK is not available here (macOS with Xcode only)', errors: new Map() })
    expect(ran).toBe(false)
  })

  it('prepends SwiftUI to an emitted file that lacks it, drops module imports, and copies only a runtime file that has one', () => {
    const rt = tree('rt-sources', {
      'WithImport.swift': 'import Foundation\nimport PyreonRuntime\npublic struct Uses {}\n',
      'Plain.swift': 'import Foundation\npublic struct Base {}\n',
    })
    const seen: Record<string, string> = {}
    let args: readonly string[] = []
    const r = typecheckSwiftAppModule(
      [{ name: 'src/screens/Home.tsx', code: 'import PyreonRouter\nstruct Home {}\n' }],
      [join(rt, 'WithImport.swift'), join(rt, 'Plain.swift')],
      ENV((_command, a) => {
        args = a
        for (const p of a.filter((x) => x.endsWith('.swift'))) seen[p] = readFileSync(p, 'utf8')
        return { status: 0, stdout: null, stderr: null }
      }),
    )
    expect(r).toEqual({ ok: true, errors: new Map(), sdk: 'macosx' })
    const swiftArgs = args.filter((a) => a.endsWith('.swift'))
    expect(swiftArgs).toHaveLength(3)
    const emitted = swiftArgs[0]!
    expect(emitted).toMatch(/PyreonAppEmit_0_Home\.swift$/)
    expect(seen[emitted]).toBe('import SwiftUI\nimport Foundation\n\nstruct Home {}\n')
    // The file with a module import is a stripped COPY (under the temp dir); the plain one is compiled in place.
    expect(swiftArgs[1]).not.toBe(join(rt, 'WithImport.swift'))
    expect(swiftArgs[1]).toMatch(/runtime-0[\\/]WithImport\.swift$/)
    expect(seen[swiftArgs[1]!]).toBe('import Foundation\n\npublic struct Uses {}\n')
    expect(swiftArgs[2]).toBe(join(rt, 'Plain.swift'))
  })

  it('keeps an emitted file that already imports SwiftUI as written', () => {
    const seen: string[] = []
    typecheckSwiftAppModule(
      [{ name: 'A b.c.tsx', code: 'import SwiftUI\nstruct A {}\n' }],
      [],
      ENV((_c, a) => {
        for (const p of a.filter((x) => x.endsWith('.swift'))) seen.push(`${p.replace(/.*[\\/]/, '')}=${readFileSync(p, 'utf8')}`)
        return { status: 0 }
      }),
    )
    // The reported name is made a safe file name (`A b.c` → `A_b_c`).
    expect(seen).toEqual(['PyreonAppEmit_0_A_b_c.swift=import SwiftUI\nstruct A {}\n'])
  })

  it('attributes a compiler error to the emitted file it was reported in', () => {
    const r = typecheckSwiftAppModule(
      [{ name: 'src/App.tsx', code: 'struct App {}\n' }],
      [],
      ENV((_c, a) => {
        const emitted = a.find((x) => x.endsWith('.swift'))!
        return { status: 1, stderr: `${emitted}:3:5: error: cannot find 'Foo' in scope\n`, stdout: '' }
      }),
    )
    expect(r.ok).toBe(false)
    expect(r.sdk).toBe('macosx')
    expect([...r.errors]).toEqual([['src/App.tsx', "src/App.tsx:3:5: error: cannot find 'Foo' in scope"]])
    expect(r.environment).toBeUndefined()
  })
})

describe('_attributeDiagnostics', () => {
  const emitted = new Map([['/t/PyreonAppEmit_0_App.swift', 'src/App.tsx']])

  it('groups errors per emitted file, puts runtime-file errors in `environment`, and ignores plain warnings', () => {
    const out = [
      '/t/PyreonAppEmit_0_App.swift:1:1: error: first',
      '/t/PyreonAppEmit_0_App.swift:2:1: error: second',
      '/t/PyreonAppEmit_0_App.swift:4:1: warning: variable was never mutated',
      '/rt/PyreonStore.swift:9:2: error: shadowed',
      'note: not a diagnostic line',
      '',
    ].join('\n')
    const r = _attributeDiagnostics(out, false, emitted)
    expect(r.ok).toBe(false)
    expect(r.errors.get('src/App.tsx')).toBe('src/App.tsx:1:1: error: first\nsrc/App.tsx:2:1: error: second')
    expect(r.environment).toBe('PyreonStore.swift:9:2: error: shadowed')
  })

  it('counts the silent-miscompile WARNING as an error: it compiles but shows `Optional(...)` on device', () => {
    const r = _attributeDiagnostics(
      '/t/PyreonAppEmit_0_App.swift:7:3: warning: string interpolation produces a debug description for an optional value; did you mean to make this explicit?',
      true,
      emitted,
    )
    expect(r.ok).toBe(false)
    expect(r.errors.get('src/App.tsx')).toMatch(/^src\/App\.tsx:7:3: error: string interpolation produces a debug description/)
  })

  it('a failed compile with no attributable line is a failure carrying the driver output, or a default sentence', () => {
    expect(_attributeDiagnostics('<unknown>: fatal: driver crashed\n', false, emitted)).toEqual({
      ok: false,
      errors: new Map(),
      environment: '<unknown>: fatal: driver crashed',
    })
    expect(_attributeDiagnostics('  \n', false, emitted)).toEqual({
      ok: false,
      errors: new Map(),
      environment: 'swiftc -typecheck failed with no output',
    })
    // A successful compile with only warnings is a pass.
    expect(_attributeDiagnostics('/t/PyreonAppEmit_0_App.swift:1:1: warning: unused', true, emitted)).toEqual({ ok: true, errors: new Map() })
  })
})
