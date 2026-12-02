// Tests for the create-multiplatform scaffold generator.
//
// The load-bearing assertions: (1) the generated file tree has every file a
// 3-target project needs, parameterized correctly by name; (2) the generated
// shared `src/App.tsx` is REAL PMTC-compilable canonical-primitive code —
// fed straight through `@pyreon/native-compiler`'s `transform()`, it must
// produce valid SwiftUI + Compose. That second check is what proves the
// scaffold isn't shipping placeholder source that wouldn't actually compile
// on native.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createCompiler,
  isKotlincAvailable,
  isSwiftcAvailable,
  validateKotlin,
  validateSwiftWithStubs,
} from '@pyreon/native-compiler'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import { describe, expect, it } from 'vitest'
import { parseArgs, writeScaffold } from '../index'
import { buildScaffold, toIdentifierLeaf, toPascalCase } from '../scaffold'

describe('name transforms', () => {
  it('toPascalCase', () => {
    expect(toPascalCase('my-app')).toBe('MyApp')
    expect(toPascalCase('todo_list app')).toBe('TodoListApp')
    expect(toPascalCase('app')).toBe('App')
  })
  it('toIdentifierLeaf strips separators + lowercases', () => {
    expect(toIdentifierLeaf('My-App')).toBe('myapp')
    expect(toIdentifierLeaf('Todo List 2')).toBe('todolist2')
  })
})

describe('buildScaffold — file tree', () => {
  const files = buildScaffold({ name: 'my-app' })
  const paths = files.map((f) => f.path)
  const get = (p: string) => files.find((f) => f.path === p)?.content ?? ''

  it('emits the shared source + all three target trees', () => {
    for (const p of [
      'src/App.tsx',
      'package.json',
      'index.html',
      'vite.config.ts',
      'src/entry-web.tsx',
      'tsconfig.json',
      'ios/project.yml',
      'ios/Sources/Main.swift',
      'ios/Sources/ContentView.swift',
      'ios/Info.plist',
      'scripts/build-ios.sh',
      'android/settings.gradle.kts',
      'android/build.gradle.kts',
      'android/app/build.gradle.kts',
      'android/app/src/main/AndroidManifest.xml',
      'scripts/build-android.sh',
      'README.md',
    ]) {
      expect(paths, `missing ${p}`).toContain(p)
    }
  })

  it('never tells the user to run a Gradle wrapper it did not generate', () => {
    // The scaffold writes no gradlew / gradle/wrapper/*, and its own scripts
    // call a bare `gradle`. A README that says `./gradlew` sends a new user to
    // "no such file" on their first Android build.
    expect(paths.some((p) => p.endsWith('gradlew') || p.includes('gradle/wrapper/'))).toBe(false)
    const readme = get('README.md')
    expect(readme).not.toContain('./gradlew')
    expect(readme).toContain('gradle assembleDebug')
  })

  it('documents the useNativeModule escape hatch in the README', () => {
    // Discoverability is the point. `useNativeModule` is what stops a new app
    // being blocked on a framework release when it needs a capability the
    // framework does not ship — but a hatch nobody knows about is no hatch, and
    // the scaffolded README is the first (often only) doc a new project reads.
    const readme = get('README.md')
    expect(readme).toContain('useNativeModule')
    // The per-platform CONTRACT is the part that is easy to get wrong and
    // produces confusing compiler errors, so assert it is spelled out rather
    // than just name-dropped.
    expect(readme).toContain('defineNativeModule')
    expect(readme).toMatch(/NO-ARGUMENT initialiser/i)
    expect(readme).toMatch(/SINGLE Context parameter/i)
  })

  it('parameterizes the name across targets', () => {
    // Swift @main struct (in Main.swift, NOT App.swift — that name
    // collides with the emitted generated/App.swift) + iOS project name.
    expect(get('ios/Sources/Main.swift')).toContain('struct MyAppApp: SwiftUI.App')
    expect(get('ios/project.yml')).toContain('name: MyApp')
    expect(get('ios/project.yml')).toContain('PRODUCT_BUNDLE_IDENTIFIER: com.example.MyApp')
    // Gradle root project + Android package.
    expect(get('android/settings.gradle.kts')).toContain('rootProject.name = "MyApp"')
    expect(get('android/app/build.gradle.kts')).toContain('namespace = "com.example.myapp"')
    // Android package path → MainActivity location + package decl.
    expect(paths).toContain('android/app/src/main/kotlin/com/example/myapp/MainActivity.kt')
    expect(get('android/app/src/main/kotlin/com/example/myapp/MainActivity.kt')).toContain(
      'package com.example.myapp',
    )
    // package.json name + web title.
    expect(get('package.json')).toContain('"name": "my-app"')
    expect(get('index.html')).toContain('<title>MyApp — Web</title>')
  })

  it('all three hosts render the same App() component', () => {
    expect(get('ios/Sources/ContentView.swift')).toContain('App()')
    expect(get('android/app/src/main/kotlin/com/example/myapp/MainActivity.kt')).toContain('App()')
    expect(get('src/entry-web.tsx')).toContain('mount(App, root)')
  })

  it('wires WebView viz-bundle staging (web/ → app resources on both native targets)', () => {
    // iOS: WebContent must be an included group so staged html/js/css
    // flatten to the bundle-resource root PyreonWebView resolves against.
    const projectYml = get('ios/project.yml')
    expect(projectYml).toContain('path: WebContent')
    // Both build scripts invoke stage-web, gated on a `web/` dir so it's
    // a no-op when the app ships no viz bundle.
    const buildIos = get('scripts/build-ios.sh')
    expect(buildIos).toContain('pyreon-native stage-web --target=ios')
    expect(buildIos).toContain('${PROJECT_DIR}/web')
    const buildAndroid = get('scripts/build-android.sh')
    expect(buildAndroid).toContain('pyreon-native stage-web --target=android')
    // Android stages into app/src/main → assets/ (file:///android_asset/).
    expect(buildAndroid).toContain('${PROJECT_DIR}/android/app/src/main')
  })

  it('rejects an empty name', () => {
    expect(() => buildScaffold({ name: '   ' })).toThrow()
  })
})

// Native runtime delivery wiring — every assertion here corresponds to a
// real scaffold bug a local end-to-end build (Android emulator + iOS
// Simulator) surfaced that compile-only validation never caught. Without
// the wiring, a scaffolded native app cannot build/launch.
describe('buildScaffold — native runtime delivery wiring (local-proof-found fixes)', () => {
  const files = buildScaffold({ name: 'my-app' })
  const get = (p: string) => files.find((f) => f.path === p)?.content ?? ''

  it('package.json depends on the native runtimes + the CLI', () => {
    const pkg = get('package.json')
    for (const dep of [
      '@pyreon/native-cli',
      '@pyreon/native-runtime-swift',
      '@pyreon/native-router-swift',
      '@pyreon/native-runtime-kotlin',
      '@pyreon/native-router-kotlin',
    ]) {
      expect(pkg, `package.json missing devDependency ${dep}`).toContain(`"${dep}"`)
    }
  })

  it('iOS project.yml wires the SPM runtimes + paths relative to ios/', () => {
    const yml = get('ios/project.yml')
    // SPM packages are reached through LINKS that `wire --ios-out` points at
    // the install's real layout. The previous hardcoded
    // `../node_modules/@pyreon/...` only exists in a FLAT install; under
    // hoisting or pnpm `xcodegen generate` fails the spec outright with
    // `Invalid local package`, which is a worse failure than a missing symbol
    // because it happens before any compile.
    expect(yml).toContain('path: PyreonPackages/native-runtime-swift')
    expect(yml).toContain('path: PyreonPackages/native-router-swift')
    expect(yml).not.toContain('path: ../node_modules/@pyreon/native-runtime-swift')
    // Target depends on both SPM packages.
    expect(yml).toContain('package: PyreonRuntime')
    expect(yml).toContain('package: PyreonRouter')
    // Source + Info paths relative to ios/ — NOT ios/Sources (bug #6).
    expect(yml).toContain('- path: Sources')
    expect(yml).toContain('- path: generated')
    expect(yml).toContain('path: Info.plist')
    expect(yml).not.toContain('path: ios/Sources')
    expect(yml).not.toContain('path: node_modules/@pyreon') // un-prefixed = wrong
    // preBuildScript reaches the root-level scripts/ from SRCROOT (ios/).
    expect(yml).toContain('bash "${SRCROOT}/../scripts/build-ios.sh"')
  })

  it('iOS lists the staged co-location group, and the build stages into it', () => {
    // The Android half of this has always worked because Gradle reads its
    // source roots at CONFIGURE time. project.yml is static YAML generated by
    // hand, so a co-located package installed after `xcodegen generate` can
    // only be reached through a path that is constant in the spec and
    // refreshed on disk — hence a staging group plus a build-time restage.
    // Without both halves, `useForm` builds on Android and fails on iOS with
    // `cannot find 'PyreonForm' in scope`.
    const yml = get('ios/project.yml')
    expect(yml).toContain('- path: PyreonNative')
    const sh = get('scripts/build-ios.sh')
    expect(sh).toContain('--ios-out=')
    // --ios-out takes the PROJECT dir and manages both halves; a caller that
    // ran only one would get a project that compiles the feature sources and
    // cannot resolve the runtime they import, or the reverse.
    expect(sh).toContain('/ios"')
    // Staging must precede the TSX compile: the emitted App.swift references
    // these symbols, so a restage afterwards would be a build too late.
    expect(sh.indexOf('--ios-out=')).toBeLessThan(sh.indexOf('build --target=ios'))
  })

  it('iOS @main lives in Main.swift, qualifies SwiftUI.App (no App.swift collision/shadow)', () => {
    // bug #7: two files named App.swift in one target is a Swift error.
    expect(files.map((f) => f.path)).not.toContain('ios/Sources/App.swift')
    const main = get('ios/Sources/Main.swift')
    // bug #8: the emitted `struct App: View` shadows the bare App protocol.
    expect(main).toContain('struct MyAppApp: SwiftUI.App')
  })

  it('Android root build.gradle.kts declares the serialization plugin version', () => {
    // bug #3: the app module applies kotlin("plugin.serialization"); its
    // version must be declared (apply false) at the root.
    expect(get('android/build.gradle.kts')).toContain(
      'kotlin("plugin.serialization") version',
    )
  })

  it('Android app build.gradle.kts wires the Kotlin runtime srcDirs + deps', () => {
    const g = get('android/app/build.gradle.kts')
    expect(g).toContain('kotlin("plugin.serialization")')
    // The monorepo-safe path: prefer the resolved pyreon-native.srcdirs file
    // (written by `pyreon-native wire`, hoisting/pnpm-safe)…
    expect(g).toContain('file("pyreon-native.srcdirs")')
    expect(g).toContain('directories.addAll(resolved)')
    // …falling back to the legacy fixed node_modules paths (flat layout).
    expect(g).toContain(
      'directories.add("../../node_modules/@pyreon/native-runtime-kotlin/src/main/kotlin")',
    )
    expect(g).toContain(
      'directories.add("../../node_modules/@pyreon/native-router-kotlin/src/main/kotlin")',
    )
    // #4946: AGP 9 deprecates `srcDir(…)` ("Use `directories` mutable set
    // instead"), so a fresh app's Gradle build warned. No scaffolded Gradle
    // file may call it.
    for (const f of files) {
      if (f.path.endsWith('.gradle.kts')) expect(f.content, f.path).not.toMatch(/\bsrcDir\s*\(/)
    }
    // Runtime-source deps (useFetch/loader @Serializable + coroutines).
    expect(g).toContain('kotlinx-serialization-json')
    expect(g).toContain('kotlinx-coroutines-android')
  })

  it('build-android.sh runs `pyreon-native wire` to resolve native srcDirs (monorepo Gap-1 fix)', () => {
    const buildAndroid = get('scripts/build-android.sh')
    expect(buildAndroid).toContain('pyreon-native wire')
    expect(buildAndroid).toContain('--android-out=')
    expect(buildAndroid).toContain('pyreon-native.srcdirs')
    // Ordering: wire must run AFTER the emit (both before gradle configures),
    // so the srcdirs file exists at Gradle config time.
    const emitIdx = buildAndroid.indexOf('pyreon-native build --target=android')
    const wireIdx = buildAndroid.indexOf('pyreon-native wire')
    expect(emitIdx).toBeGreaterThan(-1)
    expect(wireIdx).toBeGreaterThan(emitIdx)
  })

  it('Android release lane: signed release buildType + the release-test toggle', () => {
    const g = get('android/app/build.gradle.kts')
    // A release that cannot be signed cannot be installed — the release
    // buildType must reference the keystore-backed signingConfig, and
    // minify stays ON (R8 breakage only exists in a minified build).
    expect(g).toContain('signingConfigs')
    expect(g).toContain('rootProject.file("keystore.properties")')
    expect(g).toContain('signingConfig = signingConfigs.getByName("release")')
    expect(g).toContain('isMinifyEnabled = true')
    // -PpyreonReleaseTests points the instrumented suite at the signed,
    // minified release build. Without this toggle the property is silently
    // unused and a "release test run" re-tests debug.
    expect(g).toContain(
      'testBuildType = if (project.hasProperty("pyreonReleaseTests")) "release" else "debug"',
    )
  })

  it('Android release lane: keystore generator script + gitignored signing material', () => {
    const ks = get('scripts/ensure-release-keystore.sh')
    expect(ks).toContain('keytool -genkeypair')
    // Idempotent: an app-provided real upload key is never overwritten.
    expect(ks).toContain('keystore.properties present — keeping it')
    // The generated shell must carry a LITERAL ${BASH_SOURCE[0]} — an
    // unescaped TS template interpolation here would have thrown at
    // scaffold time or baked in an empty string.
    expect(ks).toContain('dirname "${BASH_SOURCE[0]}"')
    // The release-test lane's runner-startup keep is property-gated — the
    // SHIPPING config must never include it unconditionally.
    const g2 = get('android/app/build.gradle.kts')
    expect(g2).toContain('if (project.hasProperty("pyreonReleaseTests"))')
    expect(g2).toContain('proguardFile("proguard-releasetest-keep.pro")')
    // -dontshrink (NOT an enumerated keep list): the tested build disables
    // shrinking wholesale — per-class keeps were whack-a-mole (four classes
    // deep on the reference example before the shape was recognized).
    expect(get('android/app/proguard-releasetest-keep.pro')).toContain('-dontshrink')
    const gi = get('.gitignore')
    expect(gi).toContain('android/release.keystore')
    expect(gi).toContain('android/keystore.properties')
    const pkg = get('package.json')
    expect(pkg).toContain('"release:keystore"')
    expect(pkg).toContain('"release:android"')
  })

  it('Android release lane: the keystore password is random per project, never argv', () => {
    // The generated script used to give every scaffolded app the SAME
    // password (`pyreon-local`), so a leaked release.keystore was usable by
    // anyone. Run the REAL script against a stub `keytool` that records what
    // it was handed -- no JDK needed, and the assertion is on behaviour.
    const script = get('scripts/ensure-release-keystore.sh')
    expect(script).not.toContain('pyreon-local')
    const run = (): { pass: string; argv: string; props: string; mode: number } => {
      const root = mkdtempSync(join(tmpdir(), 'cmp-ks-'))
      try {
        mkdirSync(join(root, 'scripts'))
        mkdirSync(join(root, 'android'))
        mkdirSync(join(root, 'bin'))
        writeFileSync(join(root, 'scripts/ensure-release-keystore.sh'), script)
        writeFileSync(
          join(root, 'bin/keytool'),
          '#!/usr/bin/env bash\nprintf %s "$PYREON_KEYSTORE_PASS" > ../pass.txt\nprintf "%s " "$@" > ../argv.txt\ntouch release.keystore\n',
          { mode: 0o755 },
        )
        const r = spawnSync('bash', ['scripts/ensure-release-keystore.sh'], {
          cwd: root,
          env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}` },
          encoding: 'utf8',
        })
        expect(r.status, r.stderr).toBe(0)

        return {
          pass: readFileSync(join(root, 'pass.txt'), 'utf8'),
          argv: readFileSync(join(root, 'argv.txt'), 'utf8'),
          props: readFileSync(join(root, 'android/keystore.properties'), 'utf8'),
          mode: statSync(join(root, 'android/keystore.properties')).mode & 0o777,
        }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
    const a = run()
    const b = run()
    expect(a.pass).toMatch(/^[0-9a-f]{48}$/)
    expect(b.pass).toMatch(/^[0-9a-f]{48}$/)
    expect(a.pass).not.toBe(b.pass)
    // keystore.properties carries the same password keytool used, owner-only.
    expect(a.props).toContain(`storePassword=${a.pass}`)
    expect(a.props).toContain(`keyPassword=${a.pass}`)
    expect(a.mode).toBe(0o600)
    // Handed over through the environment, never on the command line.
    expect(a.argv).not.toContain(a.pass)
    expect(a.argv).toContain('-storepass:env PYREON_KEYSTORE_PASS')
  })

  it('MainActivity extends FragmentActivity (a ComponentActivity, and a BiometricPrompt host)', () => {
    // bug #4: setContent {} is an extension on ComponentActivity, not the
    // plain android.app.Activity the scaffold previously used. FragmentActivity
    // IS a ComponentActivity, and useBiometrics' BiometricPrompt needs a
    // fragment host: on a plain ComponentActivity authenticate() resolves false.
    const act = get('android/app/src/main/kotlin/com/example/myapp/MainActivity.kt')
    expect(act).toContain('import androidx.fragment.app.FragmentActivity')
    expect(act).toContain('class MainActivity : FragmentActivity()')
    expect(act).not.toContain('import android.app.Activity')
    // The runtime's BiometricPrompt gate compiles into every app that wires @pyreon/hooks.
    expect(get('android/app/build.gradle.kts')).toContain('implementation("androidx.biometric:biometric:1.1.0")')
    // A USE-gated capability (useBackgroundTasks → WorkManager) is NOT a fixed dependency: an app that never uses it
    // gets no androidx.work, no WorkManager initializer and no Room keep rule. The artifacts and R8 rules arrive from
    // the files `pyreon-native wire` writes for the capabilities the source uses.
    const gradle = get('android/app/build.gradle.kts')
    expect(gradle).not.toContain('androidx.work')
    expect(gradle).toContain('file("pyreon-native.dependencies")')
    expect(gradle).toContain('.forEach { implementation(it) }')
    expect(gradle).toContain('proguardFile("pyreon-native-rules.pro")')
    expect(get('android/app/proguard-rules.pro')).not.toContain('RoomDatabase')
  })

  it('build-android.sh stamps the FQN package the MainActivity import needs', () => {
    // bug #2: without --kotlin-package the emit lands in the anonymous
    // root package and MainActivity's `import …generated.App` fails.
    expect(get('scripts/build-android.sh')).toContain(
      '--kotlin-package=com.example.myapp.generated',
    )
  })

  it('ships a production release buildType (R8 minify) + a proguard-rules.pro', () => {
    // Production Play Store builds need a minified release. The scaffold's
    // Android project was debug-only; a `./gradlew assembleRelease` with
    // R8 was verified to build clean against the Pyreon runtime
    // (kotlinx-serialization ships its own keep rules), so the release
    // buildType ships enabled out of the box.
    const g = get('android/app/build.gradle.kts')
    expect(g).toContain('buildTypes {')
    expect(g).toContain('isMinifyEnabled = true')
    expect(g).toContain('getDefaultProguardFile("proguard-android-optimize.txt")')
    expect(g).toContain('"proguard-rules.pro"')
    // The placeholder proguard file ships (app-specific keep rules go here; a
    // use-gated capability's rules come from pyreon-native-rules.pro).
    const pg = get('android/app/proguard-rules.pro')
    expect(pg).toContain('kotlinx-serialization')
    expect(pg).toContain('NO manual rules')
  })

  // A release crash is only readable with THAT build's R8 mapping / dSYM.
  // Both used to exist only inside build output the next build replaces, so
  // a shipped build's stack could never be symbolicated. Each release lane
  // now files its symbols under symbols/<platform>/<version>-<build>/, the
  // layout `pyreon-native symbolicate` reads.
  it('release lanes retain crash symbols where pyreon-native symbolicate looks', () => {
    const g = get('android/app/build.gradle.kts')
    expect(g).toContain('import com.android.build.api.artifact.SingleArtifact')
    expect(g).toContain('onVariants(selector().withBuildType("release"))')
    expect(g).toContain('SingleArtifact.OBFUSCATION_MAPPING_FILE')
    expect(g).toContain('"../symbols/android/" + name + "-" + code')
    expect(g).toMatch(/it\.name == "assembleRelease" \|\| it\.name == "bundleRelease"[\s\S]*finalizedBy\(retain\)/)

    const archive = get('scripts/archive-ios.sh')
    expect(archive).toContain('xcodebuild archive')
    expect(archive).toContain("-destination 'generic/platform=iOS'")
    expect(archive).toContain('DEST="symbols/ios/${VERSION}-${BUILD}"')
    expect(archive).toContain('cp -R "${DSYM}" "${DEST}/"')
    // The retained dSYM is checked against the binary, not assumed.
    expect(archive).toContain('[ "${BIN_UUID}" = "${DSYM_UUID}" ]')
    const archiveParse = spawnSync('bash', ['-n'], { input: archive, encoding: 'utf8' })
    expect(archiveParse.status, archiveParse.stderr).toBe(0)

    const pkg = JSON.parse(get('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts['release:ios']).toBe('bash scripts/archive-ios.sh')
    expect(get('.gitignore')).toMatch(/^symbols\/$/m)
    expect(get('README.md')).toContain('npx pyreon-native symbolicate crash.json --symbols=symbols')
  })
})

describe('buildScaffold — the shared App.tsx is real PMTC-compilable source', () => {
  const src = buildScaffold({ name: 'my-app' }).find((f) => f.path === 'src/App.tsx')!.content
  // Direct compiler consumers supply the package owners that the installed CLI discovers.
  const { transform } = createCompiler({ plugins: [reactivityPlugin] })

  it('lowers to the expected SwiftUI shape', () => {
    const out = transform(src, { target: 'swift' }).code
    expect(out).toContain('struct App: View')
    expect(out).toContain('VStack')
    expect(out).toContain('Button')
  })

  it('lowers to the expected Compose shape', () => {
    const out = transform(src, { target: 'kotlin' }).code
    expect(out).toContain('fun App()')
    expect(out).toContain('Column')
    expect(out).toContain('Button')
  })

  it('emits no warnings on either target', () => {
    // A scaffolded app that warns on its very first build teaches the reader
    // that warnings are normal.
    expect(transform(src, { target: 'swift' }).warnings).toEqual([])
    expect(transform(src, { target: 'kotlin' }).warnings).toEqual([])
  })

  // The two specs above were named "compiles to valid SwiftUI"/"…Compose" and
  // asserted only that the emit CONTAINED some strings. That is a shape check
  // wearing a compile's name, and it is the same substitution that let a shipped
  // example ride on "0 warnings" while not building on Android at all. This is
  // the highest-stakes source in the repo — a new user's first app — so it gets
  // a real compiler.
  describe.runIf(isSwiftcAvailable())('really compiles', () => {
    it('swiftc type-checks the Swift emit', () => {
      const r = validateSwiftWithStubs(transform(src, { target: 'swift' }).code)
      expect(r.ok, r.ok ? '' : String(r.error).split('\n').slice(0, 6).join('\n')).toBe(true)
    })
  })

  describe.runIf(isKotlincAvailable())('really compiles (Kotlin)', () => {
    it('kotlinc compiles the Kotlin emit', () => {
      const r = validateKotlin(transform(src, { target: 'kotlin' }).code)
      expect(r.ok, r.ok ? '' : String(r.error).split('\n').slice(0, 6).join('\n')).toBe(true)
    })
  })
})

describe('parseArgs', () => {
  it('reads the name positionally; dir defaults to name', () => {
    expect(parseArgs(['my-app'])).toEqual({ name: 'my-app', dir: 'my-app' })
  })
  it('honors --dir / -d', () => {
    expect(parseArgs(['my-app', '--dir', './apps/x'])).toEqual({ name: 'my-app', dir: './apps/x' })
    expect(parseArgs(['my-app', '-d', 'out'])).toEqual({ name: 'my-app', dir: 'out' })
  })
  it('throws with usage when no name', () => {
    expect(() => parseArgs([])).toThrow(/Usage/)
    expect(() => parseArgs(['--dir', 'x'])).toThrow(/Usage/)
  })
})

describe('writeScaffold — real disk write', () => {
  it('writes the full tree under the target dir', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cmp-scaffold-'))
    try {
      const written = await writeScaffold('demo-app', dir)
      expect(written.length).toBeGreaterThan(15)
      // Spot-check a nested file actually landed with parameterized content.
      const app = await readFile(join(dir, 'src/App.tsx'), 'utf8')
      expect(app).toContain('export function App()')
      const main = await readFile(
        join(dir, 'android/app/src/main/kotlin/com/example/demoapp/MainActivity.kt'),
        'utf8',
      )
      expect(main).toContain('package com.example.demoapp')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
