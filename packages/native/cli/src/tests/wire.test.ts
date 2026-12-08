// `wire` — the build-wiring generator that replaces the scaffold's FIXED
// `../node_modules/@pyreon/native-runtime-*` paths with paths RESOLVED at
// build time. The load-bearing assertion is the HOISTED layout (the exact
// shape a monorepo produces, where the fixed path dangles): the generated
// Gradle srcDirs + iOS SwiftPM package paths point at the REAL install
// location, wherever hoisting/pnpm put it.
//
// Per-run tempdir via mkdtempSync (no Math.random in the path — CodeQL/#796).

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeWiring, gradleModuleProblem, renderAndroidDependenciesFile, renderAndroidProguardFile, renderAndroidSrcDirsFile, usedIdentifiers, wireApp } from '../wire'
import { resolveNativeSources } from '../native-sources'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-native-wire-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function writePackage(dir: string, manifest: Record<string, unknown>, files: string[] = []): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2))
  for (const rel of files) {
    const full = join(dir, rel)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, '// native\n')
  }
}

/** Install the four base runtimes (with their real `pyreon.native` fields +
 *  a `Package.swift` for the Swift packages) into `nodeModules`. */
function installBase(nodeModules: string): void {
  writePackage(
    join(nodeModules, '@pyreon/native-runtime-swift'),
    {
      name: '@pyreon/native-runtime-swift',
      pyreon: { native: { swift: { module: 'PyreonRuntime', dir: 'Sources/PyreonRuntime' } } },
    },
    ['Package.swift', 'Sources/PyreonRuntime/PyreonRuntime.swift'],
  )
  writePackage(
    join(nodeModules, '@pyreon/native-router-swift'),
    {
      name: '@pyreon/native-router-swift',
      pyreon: { native: { swift: { module: 'PyreonRouter', dir: 'Sources/PyreonRouter' } } },
    },
    ['Package.swift', 'Sources/PyreonRouter/PyreonRouter.swift'],
  )
  writePackage(
    join(nodeModules, '@pyreon/native-runtime-kotlin'),
    { name: '@pyreon/native-runtime-kotlin', pyreon: { native: { kotlin: { dir: 'src/main/kotlin' } } } },
    ['src/main/kotlin/com/pyreon/runtime/PyreonRuntime.kt'],
  )
  writePackage(
    join(nodeModules, '@pyreon/native-router-kotlin'),
    { name: '@pyreon/native-router-kotlin', pyreon: { native: { kotlin: { dir: 'src/main/kotlin' } } } },
    ['src/main/kotlin/com/pyreon/router/PyreonRouter.kt'],
  )
}

const APP_DEPS = {
  '@pyreon/native-runtime-swift': 'latest',
  '@pyreon/native-router-swift': 'latest',
  '@pyreon/native-runtime-kotlin': 'latest',
  '@pyreon/native-router-kotlin': 'latest',
}

describe('wire — base runtimes', () => {
  it('FLAT: SwiftPM packages point at the resolved package ROOTS (containing Package.swift), Gradle srcDirs at the kotlin roots', () => {
    const app = join(root, 'app')
    writePackage(app, { name: 'my-app', dependencies: APP_DEPS })
    installBase(join(app, 'node_modules'))

    const wiring = wireApp(app)
    expect(wiring.brokenDeclarations).toEqual([])

    // SwiftPM: two packages, each at its ROOT (not the Sources subdir).
    const modules = wiring.iosSpmPackages.map((p) => p.module).sort()
    expect(modules).toEqual(['PyreonRouter', 'PyreonRuntime'])
    const rt = wiring.iosSpmPackages.find((p) => p.module === 'PyreonRuntime')!
    expect(rt.path).toContain(join('node_modules', '@pyreon', 'native-runtime-swift'))
    expect(rt.path.endsWith('native-runtime-swift')).toBe(true) // ROOT, not /Sources/...

    // Gradle: two srcDirs at the kotlin src roots.
    expect(wiring.androidSrcDirs).toHaveLength(2)
    expect(wiring.androidSrcDirs.every((d) => d.includes(join('src', 'main', 'kotlin')))).toBe(true)
    // No co-located feature Swift yet → no target sources.
    expect(wiring.iosTargetSources).toEqual([])
  })

  it('HOISTED (the Gap-1 fix): base runtime at the workspace ROOT, absent from the app node_modules — the fixed path would dangle, wire finds it', () => {
    const app = join(root, 'apps', 'mobile')
    writePackage(app, { name: 'mobile', dependencies: APP_DEPS })
    installBase(join(root, 'node_modules')) // hoisted to monorepo root

    // The fixed scaffold Gradle path `../../node_modules/@pyreon/...` relative
    // to android/app/ (= apps/mobile/android/app/../../node_modules) does NOT
    // exist. Prove wire resolves to the REAL root install instead.
    const fixedPath = join(app, 'node_modules', '@pyreon', 'native-runtime-kotlin')
    const wiring = wireApp(app)
    expect(wiring.brokenDeclarations).toEqual([])
    for (const d of wiring.androidSrcDirs) {
      expect(d.startsWith(fixedPath)).toBe(false) // NOT the dangling per-app path
      expect(d.startsWith(join(root, 'node_modules'))).toBe(true) // the real root install
    }
    for (const p of wiring.iosSpmPackages) {
      expect(p.path.startsWith(join(root, 'node_modules'))).toBe(true)
    }
  })
})

describe('wire — co-located feature packages', () => {
  it('feature native/kotlin becomes an extra Gradle srcDir; feature native/swift (no Package.swift) becomes a co-located target source, not an SPM package', () => {
    const app = join(root, 'app')
    writePackage(app, {
      name: 'my-app',
      dependencies: { ...APP_DEPS, '@pyreon/query': 'latest' },
    })
    const nm = join(app, 'node_modules')
    installBase(nm)
    writePackage(join(nm, '@pyreon/query'), { name: '@pyreon/query' }, [
      'native/swift/PyreonQuery.swift', // NO Package.swift → co-located
      'native/kotlin/com/pyreon/runtime/PyreonQuery.kt',
    ])

    const wiring = wireApp(app)
    // Kotlin: query's dir joins the srcDir list (3 total).
    expect(wiring.androidSrcDirs).toHaveLength(3)
    expect(wiring.androidSrcDirs.some((d) => d.includes(join('query', 'native', 'kotlin')))).toBe(true)
    // Swift: query is NOT an SPM package (no Package.swift) — it's a co-located
    // source for the PyreonRuntime target.
    expect(wiring.iosSpmPackages.map((p) => p.module).sort()).toEqual(['PyreonRouter', 'PyreonRuntime'])
    const rtTarget = wiring.iosTargetSources.find((t) => t.module === 'PyreonRuntime')
    expect(rtTarget).toBeDefined()
    expect(rtTarget!.dirs.some((d) => d.includes(join('query', 'native', 'swift')))).toBe(true)
  })
})

describe('renderAndroidSrcDirsFile', () => {
  it('emits absolute dirs, one per line, with a provenance comment', () => {
    const app = join(root, 'app')
    writePackage(app, { name: 'my-app', dependencies: APP_DEPS })
    installBase(join(app, 'node_modules'))

    const wiring = computeWiring(resolveNativeSources(app))
    const text = renderAndroidSrcDirsFile(wiring)
    const lines = text.trimEnd().split('\n')
    const comments = lines.filter((l) => l.startsWith('#'))
    const dirs = lines.filter((l) => !l.startsWith('#'))
    expect(comments.length).toBeGreaterThan(0)
    expect(dirs).toEqual(wiring.androidSrcDirs)
    expect(dirs.every((d) => d.startsWith('/'))).toBe(true) // absolute

    // Round-trip: the file the scaffold reads back parses to the same dirs.
    const outFile = join(app, 'android', 'pyreon-native.srcdirs')
    mkdirSync(join(outFile, '..'), { recursive: true })
    writeFileSync(outFile, text)
    const parsed = readFileSync(outFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'))
    expect(parsed).toEqual(wiring.androidSrcDirs)
  })
})

// A capability that needs Android artifacts most apps never use (useBackgroundTasks → WorkManager) ships its Kotlin
// in a USE-gated dir (`pyreon.native.kotlinOptIn`). Wired into every app, it forced the artifact, WorkManager's
// startup initializer and a Room keep rule on all of them — and a minified release without that rule died at launch
// (NoSuchMethodException: WorkDatabase_Impl.<init>). The dir, its artifacts and its R8 rules travel together, and
// only into an app whose source names the capability.
describe('wire — use-gated (opt-in) Kotlin capabilities', () => {
  const setup = (source: string): string => {
    const app = join(root, 'app')
    writePackage(app, { name: 'my-app', dependencies: { ...APP_DEPS, '@pyreon/hooks': 'latest' } })
    mkdirSync(join(app, 'src'), { recursive: true })
    writeFileSync(join(app, 'src', 'App.tsx'), source)
    const nm = join(app, 'node_modules')
    installBase(nm)
    writePackage(
      join(nm, '@pyreon/hooks'),
      {
        name: '@pyreon/hooks',
        pyreon: {
          native: {
            kotlin: 'native/kotlin',
            kotlinOptIn: [
              {
                dir: 'native/kotlin-background',
                whenUses: ['useBackgroundTasks'],
                gradle: ['androidx.work:work-runtime:2.10.1'],
                proguard: 'native/kotlin-background/proguard.pro',
              },
            ],
          },
        },
      },
      ['native/kotlin/com/pyreon/runtime/PyreonHooks.kt', 'native/kotlin-background/com/pyreon/runtime/PyreonWork.kt'],
    )
    writeFileSync(join(nm, '@pyreon/hooks/native/kotlin-background/proguard.pro'), '-keep class * extends androidx.room.RoomDatabase { <init>(); }\n')

    return app
  }

  it('an app that does not use the capability gets neither its sources, its artifacts nor its rules', () => {
    const app = setup("import { useOnline } from '@pyreon/hooks'\nexport function App() { const net = useOnline() }\n")
    const wiring = wireApp(app)
    expect(wiring.brokenDeclarations).toEqual([])
    expect(wiring.androidSrcDirs.some((d) => d.includes('kotlin-background'))).toBe(false)
    expect(wiring.androidSrcDirs.some((d) => d.includes(join('hooks', 'native', 'kotlin')))).toBe(true)
    expect(wiring.androidDependencies).toEqual([])
    expect(wiring.androidProguardFiles).toEqual([])
    expect(renderAndroidDependenciesFile(wiring).split('\n').filter((l) => l && !l.startsWith('#'))).toEqual([])
    expect(renderAndroidProguardFile(wiring)).not.toContain('-keep')
  })

  it('an app that uses it gets the sources, the artifact and the keep rule together', () => {
    const app = setup("import { useBackgroundTasks } from '@pyreon/hooks'\nexport function App() { const bg = useBackgroundTasks() }\n")
    const wiring = wireApp(app)
    expect(wiring.androidSrcDirs.some((d) => d.endsWith(join('hooks', 'native', 'kotlin-background')))).toBe(true)
    expect(wiring.androidDependencies).toEqual(['androidx.work:work-runtime:2.10.1'])
    expect(renderAndroidDependenciesFile(wiring)).toContain('\nandroidx.work:work-runtime:2.10.1\n')
    expect(renderAndroidProguardFile(wiring)).toContain('-keep class * extends androidx.room.RoomDatabase { <init>(); }')
  })

  it('matches the name as a whole word, not a prefix of another', () => {
    const app = setup('export const useBackgroundTasksLater = 1\n')
    expect(wireApp(app).androidDependencies).toEqual([])
  })

  it('a declared opt-in dir or rules file that is missing is a broken declaration', () => {
    const app = setup("useBackgroundTasks()\n")
    rmSync(join(app, 'node_modules/@pyreon/hooks/native/kotlin-background/proguard.pro'))
    const res = resolveNativeSources(app)
    expect(res.brokenDeclarations.map((b) => b.dir.endsWith('proguard.pro'))).toEqual([true])
    expect(computeWiring(res, new Set(['useBackgroundTasks'])).androidDependencies).toEqual([])
  })
})

describe('wire — an app module that cannot take an opt-in capability fails by name', () => {
  const wiring = { androidDependencies: ['androidx.work:work-runtime:2.10.1'], androidProguardFiles: ['/x/proguard.pro'] }
  const moduleWith = (gradle: string): string => {
    const dir = join(root, 'android', 'app')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'build.gradle.kts'), gradle)

    return dir
  }

  it('a module from before the dependencies/rules files is named, with the fix', () => {
    const problem = gradleModuleProblem(wiring, moduleWith('dependencies { implementation("x") }\n'))
    expect(problem).toContain('pyreon-native.dependencies')
    expect(problem).toContain('pyreon-native-rules.pro')
    expect(problem).toContain('[Pyreon]')
  })

  it('a module that reads both files, or an app that uses no opt-in capability, passes', () => {
    expect(gradleModuleProblem(wiring, moduleWith('file("pyreon-native.dependencies")\nproguardFile("pyreon-native-rules.pro")\n'))).toBeUndefined()
    expect(gradleModuleProblem({ androidDependencies: [], androidProguardFiles: [] }, moduleWith('plain\n'))).toBeUndefined()
  })
})

describe('wire — an opt-in is wired for USE, not for a mention (#4958)', () => {
  const names = new Set(['WebView', 'useBackgroundTasks'])
  const used = (source: string, file = 'App.tsx'): string[] => [...usedIdentifiers(file, source, names)].sort()

  it('an import, a JSX element, a call and a reference count', () => {
    expect(used("import { WebView } from '@pyreon/primitives'\n")).toEqual(['WebView'])
    expect(used('export const A = () => <WebView html="x" />\n')).toEqual(['WebView'])
    expect(used('useBackgroundTasks()\n', 'a.ts')).toEqual(['useBackgroundTasks'])
    expect(used('const Host = WebView\n')).toEqual(['WebView'])
  })

  it('a comment, a string, a template string or JSX text does not', () => {
    expect(used('// a WebView later\n/* useBackgroundTasks */\nexport const s = "WebView"\nexport const t = `WebView`\nexport const A = () => <p>WebView</p>\n')).toEqual([])
  })

  it('a longer name containing it does not', () => {
    expect(used('export const FlowWebViewish = 1\nuseBackgroundTasksLater()\n')).toEqual([])
  })

  it('a file that does not parse falls back to a whole-word match (errs toward wiring)', () => {
    expect(used('this is <<< not code WebView', 'broken.tsx')).toEqual(['WebView'])
  })
})
