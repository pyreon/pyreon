#!/usr/bin/env bun
// The first Gradle run of a FRESH create-multiplatform app configures the Kotlin sources `pyreon-native wire`
// resolves (#4963).
//
//   bun scripts/native-scaffold-first-gradle.ts [extra gradle args, e.g. --offline]
//
// Scaffold an app, add `@pyreon/hooks` and a `<WebView>` (its Kotlin is co-located in hooks, not in the base
// runtime), link the declared dependencies from this checkout the way an install would, and run Gradle's
// CONFIGURATION phase once (`gradle help` through scripts/native-gradle.sh, which retries a failed download), on a
// tree where none of wire's gitignored outputs exist yet: a fresh clone. The Kotlin source directories the app module
// configured must be exactly the set wire resolves. Before #4963 they were the two hard-coded base runtimes, the
// first `assembleDebug` failed with `Unresolved reference 'PyreonWebView'`, and the second passed.
//
// Configuration only, so it takes seconds on a runner with the Gradle dependency cache: it proves the ORDER (wire
// runs before the source set is read), which is what broke; compiling the result is what the example apps' device
// lanes already do. Needs Gradle 9.6+ (AGP 9.4's minimum) on PATH and an Android SDK (ANDROID_HOME or
// ANDROID_SDK_ROOT). Runs in the Android job of native-device.yml.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linkScaffoldDependencies } from './scaffold-native-smoke'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCAFFOLDER = join(REPO, 'packages/zero/create-multiplatform/src/index.ts')
const CLI = join(REPO, 'packages/native/cli/src/cli.ts')
const LABEL = '[native-scaffold-first-gradle]'
const MARK = 'PYREON_KOTLIN_DIR '

// Prints the app module's configured Kotlin source directories, as canonical absolute paths.
const INIT_SCRIPT = `gradle.projectsEvaluated {
  def app = gradle.rootProject.project(':app')
  app.android.sourceSets.getByName('main').kotlin.directories.each { println '${MARK}' + app.file(it).canonicalPath }
}
`

const APP_TSX = `import { Stack, Text, WebView } from '@pyreon/primitives'

export function App() {
  return (
    <Stack gap="md">
      <Text>Embedded page</Text>
      <WebView html="<h1>Hello</h1>" />
    </Stack>
  )
}
`

function fail(message: string): never {
  console.error(`${LABEL} FAILED — ${message}`)
  process.exit(1)
}

async function main(gradleArgs: string[]): Promise<void> {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  if (!sdk) fail('no Android SDK: set ANDROID_HOME (Gradle needs it to configure an Android module).')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-first-gradle-'))
  const app = join(dir, 'firstbuild')
  try {
    const scaffolder = (await import(SCAFFOLDER)) as { main(argv: string[]): Promise<void> }
    await scaffolder.main(['firstbuild', '--dir', app])

    const manifestPath = join(app, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> }
    const hooksVersion = (JSON.parse(readFileSync(join(REPO, 'packages/fundamentals/hooks/package.json'), 'utf8')) as { version: string }).version
    manifest.dependencies['@pyreon/hooks'] = hooksVersion
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    writeFileSync(join(app, 'src/App.tsx'), APP_TSX)
    linkScaffoldDependencies(app, REPO)

    const srcDirsFile = join(app, 'android/app/pyreon-native.srcdirs')
    if (existsSync(srcDirsFile)) fail(`${srcDirsFile} exists before Gradle ran, so this is not a fresh checkout.`)

    const initScript = join(dir, 'print-kotlin-dirs.gradle')
    writeFileSync(initScript, INIT_SCRIPT)
    const gradle = spawnSync(
      'bash',
      [join(REPO, 'scripts/native-gradle.sh'), '-p', join(app, 'android'), 'help', '-q', '--init-script', initScript, ...gradleArgs],
      { encoding: 'utf8', env: { ...process.env, ANDROID_HOME: sdk } },
    )
    const output = `${gradle.stdout}${gradle.stderr}`
    if (gradle.status !== 0) fail(`the first Gradle configuration of a fresh scaffold failed (exit ${gradle.status}):\n${output.slice(-4000)}`)

    const own = new Set(['src/main/java', 'src/main/kotlin'].map((p) => join(realpathSync(join(app, 'android/app')), p)))
    const configured = output
      .split('\n')
      .filter((l) => l.startsWith(MARK))
      .map((l) => l.slice(MARK.length).trim())
      .filter((p) => !own.has(p))
      .sort()

    const wire = spawnSync('bun', [CLI, 'wire', `--app=${app}`, '--json'], { encoding: 'utf8' })
    if (wire.status !== 0) fail(`pyreon-native wire failed (exit ${wire.status}):\n${wire.stderr}`)
    const wired = (JSON.parse(wire.stdout) as { androidSrcDirs: string[] }).androidSrcDirs.map((p) => realpathSync(p)).sort()

    const show = (list: string[]) => list.map((p) => `\n    ${p}`).join('')
    if (JSON.stringify(configured) !== JSON.stringify(wired)) {
      fail(`the first configuration did not compile the sources wire resolves.\n  configured:${show(configured)}\n  wire:${show(wired)}`)
    }
    const hooksKotlin = realpathSync(join(REPO, 'packages/fundamentals/hooks/native/kotlin'))
    if (!configured.includes(hooksKotlin)) fail(`@pyreon/hooks' co-located Kotlin (${hooksKotlin}) is not configured:${show(configured)}`)
    if (!existsSync(srcDirsFile)) fail(`${srcDirsFile} was not written by the configuration.`)

    console.log(`${LABEL} ✓ the first Gradle configuration of a fresh scaffold compiles the ${configured.length} source roots wire resolves:${show(configured)}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) await main(process.argv.slice(2))
