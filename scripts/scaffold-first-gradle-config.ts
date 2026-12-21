#!/usr/bin/env bun
// The first Gradle run of a FRESH create-multiplatform app configures the Kotlin sources `pyreon-native wire`
// resolves (#4963).
//
//   bun scripts/scaffold-first-gradle-config.ts [extra gradle args, e.g. --offline]
//
// Scaffold an app, add `@pyreon/hooks` and a `<WebView>` (co-located Kotlin outside the base runtime: hooks' always-wired
// `native/kotlin`, and `@pyreon/primitives`' use-gated `native/kotlin-webview-host`), link the declared dependencies
// from this checkout the way an install would, and run Gradle's
// CONFIGURATION phase once (`gradle help` through scripts/native-gradle.sh, which retries a failed download), on a
// tree where none of wire's gitignored outputs exist yet: a fresh clone. The Kotlin source directories the app module
// configured must be exactly the set wire resolves. Before #4963 they were the two hard-coded base runtimes, the
// first `assembleDebug` failed with `Unresolved reference 'PyreonWebView'`, and the second passed.
//
// Then, on the same app: the `pyreonCompile` task (the PMTC emit, no Kotlin compile) with a PATH that has no node
// dir, which must run with the node the configuration resolved; and a configuration with no node at all, which must
// warn and reuse the last wiring, or fail naming `pyreon.node` when there is none.
//
// No Kotlin is compiled, so it takes seconds on a runner with the Gradle dependency cache: it proves the ORDER (wire
// runs before the source set is read) and the node handling, which is what broke. Needs Gradle 9.6+ (AGP 9.5's
// minimum) on PATH and an Android SDK (ANDROID_HOME or ANDROID_SDK_ROOT). Runs in scaffold-gradle.yml.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linkScaffoldDependencies } from './scaffold-native-smoke'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCAFFOLDER = join(REPO, 'packages/zero/create-multiplatform/src/index.ts')
const CLI = join(REPO, 'packages/native/cli/src/cli.ts')
const LABEL = '[scaffold-first-gradle-config]'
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

const show = (list: string[]): string => list.map((p) => `\n    ${p}`).join('')

interface Run {
  readonly status: number | null
  readonly out: string
}

/** `gradle -p <app>/android <args>` through scripts/native-gradle.sh (retries a failed download only). */
function gradle(app: string, args: string[], env: Record<string, string>): Run {
  const r = spawnSync('bash', [join(REPO, 'scripts/native-gradle.sh'), '-p', join(app, 'android'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })

  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

/** Scaffold the app, add @pyreon/hooks and a <WebView>, link its dependencies from this checkout. */
async function scaffoldApp(app: string): Promise<void> {
  const scaffolder = (await import(SCAFFOLDER)) as { main(argv: string[]): Promise<void> }
  await scaffolder.main(['firstbuild', '--dir', app])
  const manifestPath = join(app, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: Record<string, string> }
  const hooks = JSON.parse(readFileSync(join(REPO, 'packages/fundamentals/hooks/package.json'), 'utf8')) as { version: string }
  manifest.dependencies['@pyreon/hooks'] = hooks.version
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(join(app, 'src/App.tsx'), APP_TSX)
  linkScaffoldDependencies(app, REPO)
}

/** 1. The first configuration of a fresh checkout configures exactly the roots wire resolves. */
function checkFirstConfiguration(app: string, dir: string, env: Record<string, string>, gradleArgs: string[]): void {
  const srcDirsFile = join(app, 'android/app/pyreon-native.srcdirs')
  if (existsSync(srcDirsFile)) fail(`${srcDirsFile} exists before Gradle ran, so this is not a fresh checkout.`)
  const initScript = join(dir, 'print-kotlin-dirs.gradle')
  writeFileSync(initScript, INIT_SCRIPT)
  const first = gradle(app, ['help', '-q', '--init-script', initScript, ...gradleArgs], env)
  if (first.status !== 0) fail(`the first Gradle configuration of a fresh scaffold failed (exit ${first.status}):\n${first.out.slice(-4000)}`)

  const own = new Set(['src/main/java', 'src/main/kotlin'].map((p) => join(realpathSync(join(app, 'android/app')), p)))
  const configured = first.out
    .split('\n')
    .filter((l) => l.startsWith(MARK))
    .map((l) => l.slice(MARK.length).trim())
    .filter((p) => !own.has(p))
    .sort()
  const wire = spawnSync('bun', [CLI, 'wire', `--app=${app}`, '--json'], { encoding: 'utf8' })
  if (wire.status !== 0) fail(`pyreon-native wire failed (exit ${wire.status}):\n${wire.stderr}`)
  const wired = (JSON.parse(wire.stdout) as { androidSrcDirs: string[] }).androidSrcDirs.map((p) => realpathSync(p)).sort()
  if (JSON.stringify(configured) !== JSON.stringify(wired)) {
    fail(`the first configuration did not compile the sources wire resolves.\n  configured:${show(configured)}\n  wire:${show(wired)}`)
  }
  const hooksKotlin = realpathSync(join(REPO, 'packages/fundamentals/hooks/native/kotlin'))
  if (!configured.includes(hooksKotlin)) fail(`@pyreon/hooks' co-located Kotlin (${hooksKotlin}) is not configured:${show(configured)}`)
  // The use-gated half: the app renders a <WebView>, so primitives' WebView host must be configured too (#5174).
  const webViewHost = realpathSync(join(REPO, 'packages/core/primitives/native/kotlin-webview-host'))
  if (!configured.includes(webViewHost)) fail(`@pyreon/primitives' use-gated WebView host (${webViewHost}) is not configured:${show(configured)}`)
  if (!existsSync(srcDirsFile)) fail(`${srcDirsFile} was not written by the configuration.`)
  console.log(`${LABEL} ✓ the first Gradle configuration of a fresh scaffold compiles the ${configured.length} source roots wire resolves:${show(configured)}`)
}

/**
 * 2. The compile task uses the node the configuration resolved, not the PATH Gradle was started with: an IDE
 * launched from the Dock has no node on PATH. pyreonCompile (the PMTC emit only) with system dirs plus Gradle.
 */
function checkCompileWithoutNodeOnPath(app: string, env: Record<string, string>, gradleArgs: string[]): void {
  const gradleBin = Bun.which('gradle')
  if (!gradleBin) fail('gradle is not on PATH.')
  const bare = ['/usr/bin', '/bin', dirname(gradleBin)].join(':')
  const compile = gradle(app, [':app:pyreonCompile', '--info', ...gradleArgs], { ...env, PATH: bare })
  if (compile.status !== 0) fail(`pyreonCompile failed with a PATH without node (${bare}):\n${compile.out.slice(-4000)}`)
  const emitted = join(app, 'android/app/src/main/kotlin/com/example/firstbuild/generated/App.kt')
  if (!existsSync(emitted)) fail(`pyreonCompile passed but wrote no ${emitted}.`)
  const usedNode = /\[Pyreon\] node: (\S+)/.exec(compile.out)?.[1] ?? '(node not logged)'
  const onBare = Bun.which('node', { PATH: bare })
  const note = onBare ? ` (note: ${onBare} is on that PATH, so the install-location search was not exercised here)` : ''
  console.log(`${LABEL} ✓ pyreonCompile ran with PATH=${bare}, using ${usedNode}${note}`)
}

/** 3. No node at all (an explicit pyreon.node is used alone): reuse the last wiring with a warning, else fail. */
function checkNoNode(app: string, env: Record<string, string>, gradleArgs: string[]): void {
  const noNode = () => gradle(app, ['help', '-Ppyreon.node=/nonexistent/node', ...gradleArgs], env)
  const fallback = noNode()
  const warned = fallback.out.includes('[Pyreon] no node to run pyreon-native wire with') && fallback.out.includes('Using the source roots the last successful wire wrote')
  if (fallback.status !== 0 || !warned) {
    fail(`with no node and an earlier wiring, the configuration should warn and pass (exit ${fallback.status}):\n${fallback.out.slice(-3000)}`)
  }
  rmSync(join(app, 'android/app/pyreon-native.srcdirs'))
  const none = noNode()
  if (none.status === 0 || !none.out.includes('[Pyreon] no node to run pyreon-native wire with') || !none.out.includes('pyreon.node=/nonexistent/node')) {
    fail(`with no node and no earlier wiring, the configuration should fail naming pyreon.node (exit ${none.status}):\n${none.out.slice(-3000)}`)
  }
  console.log(`${LABEL} ✓ no node: warns and uses the last wiring when there is one, fails naming pyreon.node when not`)
}

async function main(gradleArgs: string[]): Promise<void> {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  if (!sdk) fail('no Android SDK: set ANDROID_HOME (Gradle needs it to configure an Android module).')
  const env = { ANDROID_HOME: sdk }
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-first-gradle-'))
  const app = join(dir, 'firstbuild')
  try {
    await scaffoldApp(app)
    checkFirstConfiguration(app, dir, env, gradleArgs)
    checkCompileWithoutNodeOnPath(app, env, gradleArgs)
    checkNoNode(app, env, gradleArgs)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) await main(process.argv.slice(2))
