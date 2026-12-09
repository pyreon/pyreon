// Scaffold generator for `create-multiplatform` — turns one project name
// into a complete web + iOS + Android project sharing ONE `src/App.tsx`.
//
// Pure function: `buildScaffold(opts) → FileSpec[]`. No filesystem access
// here (the CLI half writes the files) — so the generator is unit-testable
// in isolation, and the generated shared `App.tsx` can be fed straight
// through PMTC's `transform()` to prove it compiles to SwiftUI + Compose.
//
// Templates mirror the proven `examples/native-todomvc` hosts (web root,
// ios/, android/) (same XcodeGen / Gradle / Vite shapes), parameterized by name. The
// per-platform PROJECT configs (project.yml, Gradle, Info.plist, Vite) are
// copied from those maintained shells; what this package verifies itself is
// the GENERATOR output structure + that the shared source is real
// PMTC-compilable canonical-primitive code. Full device builds are the
// `native-device` CI gate's job (a separate, infra-gated arc).

import { mcpJson, renderCoreRules, renderToolsSection, runScript } from '@pyreon/ai-guidance'
import { PYREON_DEP_RANGE } from './own-version'

/** The width of the oxfmt preset the scaffold ships (`@pyreon/lint/oxfmt`). */
const PRINT_WIDTH = 100

/**
 * The `vite` range the scaffold installs. `@pyreon/vite-plugin` (and the
 * `@pyreon/zero*` packages) declare `vite` as a peer, so the app's Vite is the
 * only copy; this floor must satisfy those peer ranges (#4926, locked by
 * `vite-range.test.ts`).
 */
export const VITE_RANGE = '^8.3.8'

/**
 * A JSON file in the shape the shipped formatter gives it, so a new project's
 * first `bun run format` leaves it alone. `JSON.stringify(_, null, 2)` already
 * matches oxfmt for objects (an expanded object stays expanded); the one
 * difference is arrays: oxfmt puts an array of plain values on one line when
 * that line fits in the print width.
 */
export function jsonFile(value: unknown): string {
  const lines = JSON.stringify(value, null, 2).split('\n')
  const out: string[] = []
  let i = 0

  // A line walk, not a regex: a backtracking pattern over the indentation
  // is polynomial on long runs of spaces (CodeQL js/polynomial-redos).
  while (i < lines.length) {
    const line = lines[i] as string
    const collapsed = line.endsWith('[') ? collapseScalarArray(lines, i) : null

    if (collapsed && collapsed.text.length <= PRINT_WIDTH) {
      out.push(collapsed.text)
      i = collapsed.next
    } else {
      out.push(line)
      i++
    }
  }

  return `${out.join('\n')}\n`
}

/**
 * The array opened on `lines[start]` as one line, when every element is a
 * plain value; `next` is the line after its closing bracket.
 */
function collapseScalarArray(lines: string[], start: number): { text: string; next: number } | null {
  const open = lines[start] as string
  const indent = open.length - open.trimStart().length
  const itemIndent = ' '.repeat(indent + 2)
  const items: string[] = []
  let j = start + 1

  for (; j < lines.length; j++) {
    const line = lines[j] as string
    if (!line.startsWith(itemIndent) || line[indent + 2] === ' ') break
    const item = line.slice(indent + 2)
    const bare = item.endsWith(',') ? item.slice(0, -1) : item
    if (!isJsonScalar(bare)) break
    items.push(bare)
  }

  const close = lines[j]
  if (items.length === 0 || close === undefined) return null
  const closing = close.slice(indent)
  if (close.slice(0, indent).trim() !== '' || (closing !== ']' && closing !== '],')) return null

  return { text: `${open}${items.join(', ')}${closing}`, next: j + 1 }
}

function isJsonScalar(text: string): boolean {
  if (text.startsWith('{') || text.startsWith('[')) return false
  try {
    JSON.parse(text)

    return true
  } catch {
    return false
  }
}

/** A single file the scaffold emits, relative to the project root. */
export interface FileSpec {
  /** POSIX-style relative path, e.g. `ios/Sources/App.swift`. */
  path: string
  /** Full file contents. */
  content: string
}

export interface ScaffoldOptions {
  /** Project name — kebab-case recommended (`my-app`). Drives the Swift
   *  `@main` struct, the Gradle `rootProject.name`, the bundle id, and the
   *  web `<title>`. */
  name: string
  /** The URL scheme the app is opened by (`myapp` → `myapp://item/42`). Defaults to the project's identifier. */
  scheme?: string
  /**
   * The package manager the scaffolder ran through (`npm_config_user_agent`).
   * `.mcp.json` and the commands in AGENTS.md use it. Default npm (`npx`
   * ships with Node).
   */
  packageManager?: 'bun' | 'npm' | 'pnpm' | 'yarn' | undefined
  /** Its version: yarn 1 needs `--silent` to keep its banner off the MCP server's stdout. */
  packageManagerVersion?: string | undefined
}

/**
 * Schemes that belong to the platform or to web links, never to one app. `http`/`https` are the
 * universal-link / app-link case, which needs a verified domain and is configured separately.
 */
/**
 * The app's ONE version source (REL-3), at the project root. xcconfig syntax because Xcode reads it as the
 * app target's base configuration (`configFiles` in ios/project.yml); the Android build reads the same two
 * keys with {@link GRADLE_VERSION_READER}. `tests/version-source.test.ts` holds the scaffold and every
 * example app to this file and that reader.
 */
export const VERSION_XCCONFIG = `// The app's ONE version source, read by both native builds:
//   iOS     ios/project.yml sets this file as the app target's base configuration, and
//           Info.plist reads $(MARKETING_VERSION) / $(CURRENT_PROJECT_VERSION).
//   Android android/app/build.gradle.kts reads the same two keys for versionName / versionCode.
// A store rejects a build number it has seen: raise CURRENT_PROJECT_VERSION for every upload.
// CURRENT_PROJECT_VERSION is a whole number (it is the Android versionCode too).
MARKETING_VERSION = 0.0.1
CURRENT_PROJECT_VERSION = 1
`

/**
 * The Gradle half of the version source, pasted verbatim after `plugins { }` in every app module
 * (the scaffold's and each example's — `tests/version-source.test.ts` compares the text). A missing file or
 * key, or a build number that is not a valid versionCode, fails the build by name instead of falling back
 * to a default a store would reject as a duplicate.
 */
export const GRADLE_VERSION_READER = `// ── The app's ONE version source: ../version.xcconfig ──
// The iOS build reads the same file (ios/project.yml \`configFiles\`), so a release
// bump is one edit: MARKETING_VERSION is versionName and CFBundleShortVersionString,
// CURRENT_PROJECT_VERSION is versionCode and CFBundleVersion.
val pyreonVersionFile = rootProject.file("../version.xcconfig")

fun pyreonVersion(key: String): String {
    if (!pyreonVersionFile.exists()) {
        throw GradleException("[Pyreon] \${pyreonVersionFile.path} is missing. It is the app's one version source (MARKETING_VERSION, CURRENT_PROJECT_VERSION), shared with the iOS build.")
    }
    val value = pyreonVersionFile.readLines()
        .map { it.substringBefore("//").trim() }
        .firstOrNull { it.contains("=") && it.substringBefore("=").trim() == key }
        ?.substringAfter("=")
        ?.trim()
    if (value.isNullOrEmpty()) {
        throw GradleException("[Pyreon] \${pyreonVersionFile.path} sets no $key. Add the line: $key = <value>")
    }
    return value
}

fun pyreonVersionCode(): Int {
    val raw = pyreonVersion("CURRENT_PROJECT_VERSION")
    val code = raw.toIntOrNull()
    if (code == null || code < 1 || code > 2100000000) {
        throw GradleException("[Pyreon] CURRENT_PROJECT_VERSION in \${pyreonVersionFile.path} is \\"$raw\\". It is the Android versionCode as well, so it must be a whole number from 1 to 2100000000.")
    }
    return code
}
`

/**
 * The oldest Node major `@pyreon/native-cli` runs on: its `engines.node` (`tests/first-gradle-build.test.ts` reads it).
 * Both node searches skip an older node, so a stale `/usr/local/bin/node` does not shadow a current nvm one.
 */
export const NODE_MIN_MAJOR = 22

/**
 * Where BOTH native builds look for node after PATH, in this order: the Gradle module (`GRADLE_NATIVE_WIRING`) and
 * the build scripts (`SH_RESOLVE_NODE`) are generated from this one table, so the two searches cannot drift. `where`
 * is what each pair names (the test checks both sides contain it); `shell: null` is a Windows-only location.
 */
export const NODE_INSTALL_LOCATIONS: readonly { where: string; kotlin: string; shell: string | null }[] = [
  { where: '/opt/homebrew/bin/node', kotlin: 'add(File("/opt/homebrew/bin/node"))', shell: '"/opt/homebrew/bin/node"' },
  { where: '/usr/local/bin/node', kotlin: 'add(File("/usr/local/bin/node"))', shell: '"/usr/local/bin/node"' },
  { where: 'VOLTA_HOME', kotlin: 'env("VOLTA_HOME")?.let { add(File(it, "bin/" + exe)) }', shell: '"${VOLTA_HOME:+${VOLTA_HOME}/bin/node}"' },
  { where: 'NVM_BIN', kotlin: 'env("NVM_BIN")?.let { add(File(it, exe)) }', shell: '"${NVM_BIN:+${NVM_BIN}/node}"' },
  {
    where: '.nvm/versions/node',
    kotlin: 'pyreonNewestNode(File(home, ".nvm/versions/node"), "bin/node")?.let { add(it) }',
    shell: '"$(pyreon_newest_node "${HOME:+${HOME}/.nvm/versions/node}" bin/node)"',
  },
  {
    where: 'FNM_DIR',
    kotlin: 'env("FNM_DIR")?.let { pyreonNewestNode(File(it, "node-versions"), "installation/bin/node")?.let { add(it) } }',
    shell: '"$(pyreon_newest_node "${FNM_DIR:+${FNM_DIR}/node-versions}" installation/bin/node)"',
  },
  {
    where: '.local/share/fnm/node-versions',
    kotlin: 'pyreonNewestNode(File(home, ".local/share/fnm/node-versions"), "installation/bin/node")?.let { add(it) }',
    shell: '"$(pyreon_newest_node "${HOME:+${HOME}/.local/share/fnm/node-versions}" installation/bin/node)"',
  },
  {
    where: 'Library/Application Support/fnm/node-versions',
    kotlin: 'pyreonNewestNode(File(home, "Library/Application Support/fnm/node-versions"), "installation/bin/node")?.let { add(it) }',
    shell: '"$(pyreon_newest_node "${HOME:+${HOME}/Library/Application Support/fnm/node-versions}" installation/bin/node)"',
  },
  {
    where: 'APPDATA',
    kotlin: 'env("APPDATA")?.let { pyreonNewestNode(File(it, "fnm/node-versions"), "installation/node.exe")?.let { add(it) } }',
    shell: null,
  },
  { where: 'ProgramFiles', kotlin: 'env("ProgramFiles")?.let { add(File(it, "nodejs/node.exe")) }', shell: null },
]

const KOTLIN_NODE_LOCATIONS = NODE_INSTALL_LOCATIONS.map((l) => `    ${l.kotlin}`).join('\n')
const SHELL_NODE_LOCATIONS = NODE_INSTALL_LOCATIONS.flatMap((l) => (l.shell === null ? [] : [`    ${l.shell}`])).join(' \\\n')

/**
 * Resolve the app's Pyreon native wiring while Gradle CONFIGURES the app module (#4963).
 *
 * The Kotlin source roots, artifacts and R8 rules of the Pyreon packages the app installs are only known after
 * `pyreon-native wire` walks node_modules, and Gradle fixes a source set's directories at configuration time, before
 * any task runs. Wire used to run from `scripts/build-android.sh` in the `pyreonCompile` task, i.e. at EXECUTION
 * time, so the first build of a fresh checkout (the three files it writes are gitignored) or the first build after
 * installing a package configured the stale list and failed in `compileDebugKotlin`. Running it here makes one
 * `gradle assembleDebug` (or an Android Studio sync) correct on its first run.
 *
 * `providers.exec` is the configuration-cache-safe way to run a process at configuration time: Gradle re-runs it to
 * check a cached entry, and `--json` makes its stdout carry the whole wiring, so an installed or removed package
 * invalidates the entry. The CLI is started with `<node> <bin>`, not `npx`: no shell, no `.cmd` shim on Windows, and
 * an app whose dependencies are not installed gets a `[Pyreon]` message instead of npx fetching a package. Nothing
 * here touches the network, so it works under `--offline`.
 *
 * Node is resolved ONCE (`pyreon.node`, else PATH, else the usual install locations, because an IDE launched from
 * the Dock lacks the shell's PATH) and handed to the `pyreonCompile` task as `PYREON_NODE`, so the configuration
 * and the build cannot disagree about it. With no node at all, a sync falls back to the source roots an earlier wire
 * wrote, with a warning; a wire that ran and failed never falls back.
 *
 * `tests/first-gradle-build.test.ts` locks this text, its ordering and the search order;
 * `scripts/scaffold-first-gradle-config.ts` runs the real Gradle configuration of a fresh scaffold
 * (`.github/workflows/scaffold-gradle.yml`).
 */
export const GRADLE_NATIVE_WIRING = `// ── Pyreon native wiring, resolved while Gradle configures this module ──
// The Pyreon Kotlin runtimes and every installed package's co-located Kotlin ship as
// source in node_modules. \`pyreon-native wire\` resolves them (hoisted, pnpm and monorepo
// layouts included) and writes pyreon-native.srcdirs, pyreon-native.dependencies and
// pyreon-native-rules.pro beside this file. It runs HERE, before the source set below is
// read, so the first build of a fresh checkout and the first build after installing a
// package compile the right sources. The three files are generated: never commit them.
val pyreonAppDir: File = rootProject.projectDir.parentFile
val pyreonSrcDirsFile: File = file("pyreon-native.srcdirs")
val pyreonNativeCli: File = generateSequence(pyreonAppDir) { it.parentFile }
    .map { File(it, "node_modules/@pyreon/native-cli/bin/pyreon-native.js") }
    .firstOrNull { it.isFile }
    ?: throw GradleException(
        "[Pyreon] @pyreon/native-cli is not installed: no node_modules/@pyreon/native-cli in " +
            pyreonAppDir.path + " or a parent directory. Install the app's dependencies first " +
            "(npm install in " + pyreonAppDir.path + "), then build again.",
    )

// ONE node for every Pyreon step of this build: wire below and the pyreonCompile task.
// pyreon.node in android/gradle.properties wins and is used alone. Otherwise node on PATH,
// then the usual install locations, because Android Studio started from the Dock does not
// see your shell's PATH: Homebrew, /usr/local, Volta, nvm (NVM_BIN, then the newest
// ~/.nvm version), fnm (newest version), and the Windows installs. A node older than
// ${NODE_MIN_MAJOR} (what @pyreon/native-cli needs) is skipped.
val pyreonNodeMinMajor = ${NODE_MIN_MAJOR}
fun pyreonVersionKey(name: String): List<Int> = name.trimStart('v').split('.').map { it.toIntOrNull() ?: 0 }
fun pyreonNewestNode(versionsDir: File, binary: String): File? = versionsDir.listFiles().orEmpty()
    .filter { File(it, binary).let { node -> node.isFile && node.canExecute() } }
    .maxWithOrNull { a, b ->
        val x = pyreonVersionKey(a.name)
        val y = pyreonVersionKey(b.name)
        x.zip(y).map { (p, q) -> p.compareTo(q) }.firstOrNull { it != 0 } ?: x.size.compareTo(y.size)
    }
    ?.let { File(it, binary) }
fun pyreonNodeMajor(node: File): Int? = try {
    providers.exec {
        commandLine(node.path, "--version")
        isIgnoreExitValue = true
    }.standardOutput.asText.get().trim().removePrefix("v").substringBefore('.').toIntOrNull()
} catch (e: Exception) {
    null
}
val pyreonNodeSetting: String? = providers.gradleProperty("pyreon.node").orNull
val pyreonNodeCandidates: List<File> = if (pyreonNodeSetting != null) listOf(File(pyreonNodeSetting)) else buildList {
    val env = { name: String -> providers.environmentVariable(name).orNull }
    val home = File(System.getProperty("user.home"))
    val exe = if (System.getProperty("os.name").startsWith("Windows")) "node.exe" else "node"
    env("PATH")?.split(File.pathSeparator)?.filter { it.isNotEmpty() }?.forEach { add(File(it, exe)) }
${KOTLIN_NODE_LOCATIONS}
}
val pyreonTooOldNodes = mutableListOf<String>()
val pyreonNode: File? = pyreonNodeCandidates.asSequence()
    .filter { it.isFile && it.canExecute() }
    .firstOrNull { node ->
        val major = pyreonNodeMajor(node)
        val ok = major != null && major >= pyreonNodeMinMajor
        if (!ok) pyreonTooOldNodes.add(node.path + " (Node " + (major?.toString() ?: "unknown") + ")")
        ok
    }
if (pyreonNode != null) logger.info("[Pyreon] node: " + pyreonNode.path)

// Without a node, an IDE sync can still use the source roots an earlier wire wrote
// (with a warning); the build itself needs node too. A wire that RAN and failed never
// falls back: its error is a real problem with this app's dependencies.
val pyreonNoNode: String? = if (pyreonNode != null) null else if (pyreonTooOldNodes.isNotEmpty())
    "[Pyreon] found only a node older than " + pyreonNodeMinMajor + ": " + pyreonTooOldNodes.joinToString(", ") +
        ". @pyreon/native-cli needs Node " + pyreonNodeMinMajor + " or newer: install it, or set " +
        "pyreon.node=/absolute/path/to/node in android/gradle.properties."
else
    "[Pyreon] no node to run pyreon-native wire with: " +
        (if (pyreonNodeSetting != null) "pyreon.node=" + pyreonNodeSetting + " is not an executable file"
        else "none on PATH or in the usual install locations") +
        ". Install Node.js, or set pyreon.node=/absolute/path/to/node in android/gradle.properties."
val pyreonWireProblem: String? = if (pyreonNode == null) pyreonNoNode else {
    val wire = providers.exec {
        workingDir = pyreonAppDir
        commandLine(
            pyreonNode.path, pyreonNativeCli.path, "wire",
            "--app=" + pyreonAppDir.path,
            "--android-out=" + pyreonSrcDirsFile.path,
            "--json",
        )
        isIgnoreExitValue = true
    }
    val exit = try {
        wire.result.get().exitValue
    } catch (e: Exception) {
        throw GradleException("[Pyreon] could not start " + pyreonNode.path + " to run pyreon-native wire: " + e.message, e)
    }
    if (exit == 0) null else throw GradleException(
        "[Pyreon] pyreon-native wire failed (exit " + exit + "), so this app's native sources " +
            "are unknown. Its output:\\n" + wire.standardError.asText.get(),
    )
}
if (pyreonWireProblem != null) {
    if (!pyreonSrcDirsFile.isFile) throw GradleException(pyreonWireProblem)
    logger.warn(
        pyreonWireProblem + " Using the source roots the last successful wire wrote to " +
            pyreonSrcDirsFile.path + "; they are out of date if a package changed since.",
    )
}
val pyreonKotlinSrcDirs: List<String> = pyreonSrcDirsFile.readLines()
    .map { it.trim() }
    .filter { it.isNotEmpty() && !it.startsWith("#") }
`

/**
 * The first lines of each scaffolded build script after `PROJECT_DIR`: a fresh clone has no node_modules, so name
 * the install command. Walks up so a hoisted monorepo install counts, and leaves `pyreon_cli_dir` (the directory
 * whose node_modules holds the CLI) for {@link SH_RESOLVE_NODE}. Xcode shows an `error:` line as a build error.
 */
export const SH_REQUIRE_NATIVE_CLI = `# A fresh clone has no node_modules yet: say so by name, with the install command.
pyreon_cli_dir="\${PROJECT_DIR}"
while [[ ! -f "\${pyreon_cli_dir}/node_modules/@pyreon/native-cli/package.json" ]]; do
  if [[ "\${pyreon_cli_dir}" == "/" || "\${pyreon_cli_dir}" == "." ]]; then
    echo "error: [Pyreon] @pyreon/native-cli is not installed: no node_modules/@pyreon/native-cli in \${PROJECT_DIR} or a parent directory. Install the app's dependencies first (npm install in \${PROJECT_DIR}), then build again." >&2
    exit 1
  fi
  pyreon_cli_dir="$(dirname "\${pyreon_cli_dir}")"
done
`

/**
 * Follows {@link SH_REQUIRE_NATIVE_CLI} in each build script: resolve ONE node and define `pyreon_native`, which runs
 * the installed CLI with it. Never `npx`: Xcode runs build phases, and Android Studio its Gradle, without the shell's
 * PATH, so `npx` is "command not found" exactly where these scripts run. Under Gradle, `PYREON_NODE` is the node the
 * configuration resolved (`GRADLE_NATIVE_WIRING`), so wire and the compile use the same one. Same search order.
 */
export const SH_RESOLVE_NODE = `# ONE node for every Pyreon step, never npx: Xcode runs build phases, and Android Studio
# its Gradle, without your shell's PATH. In order: PYREON_NODE (the Gradle build sets it to
# the node it resolved), NODE_BINARY or PYREON_NODE from ios/.xcode.env.local (gitignored;
# e.g. export NODE_BINARY=$(command -v node)), then node on PATH and the usual install
# locations: Homebrew, /usr/local, Volta, nvm (NVM_BIN, then the newest ~/.nvm version), fnm.
# A named node is used alone; a searched node older than ${NODE_MIN_MAJOR} (what @pyreon/native-cli
# needs) is skipped.
pyreon_node_min=${NODE_MIN_MAJOR}
pyreon_newest_node() { # <versions dir, may be empty> <node path inside one version>
  local version
  if [[ -z "$1" || ! -d "$1" ]]; then return 0; fi
  # Newest first; the first version directory that holds an executable node wins.
  while IFS= read -r version; do
    if [[ -n "\${version}" && -f "$1/\${version}/$2" && -x "$1/\${version}/$2" ]]; then
      echo "$1/\${version}/$2"
      return 0
    fi
  done < <(ls "$1" 2>/dev/null | awk '{ v = $0; sub(/^v/, "", v); split(v, p, "."); printf "%09d%09d%09d %s\\n", p[1], p[2], p[3], $0 }' | sort -r | cut -d' ' -f2- || true)
}
pyreon_node_major() { # <node> -> its major version, or nothing
  local v
  v="$("$1" --version 2>/dev/null || true)"
  v="\${v#v}"
  v="\${v%%.*}"
  if [[ "\${v}" =~ ^[0-9]+$ ]]; then echo "\${v}"; fi
}
pyreon_node_help="Install Node \${pyreon_node_min} or newer, or name it: NODE_BINARY=/absolute/path/to/node in ios/.xcode.env.local (Xcode), pyreon.node=/absolute/path/to/node in android/gradle.properties (Gradle)."
if [[ -z "\${PYREON_NODE:-}" && -f "\${PROJECT_DIR}/ios/.xcode.env.local" ]]; then
  # shellcheck disable=SC1091
  source "\${PROJECT_DIR}/ios/.xcode.env.local"
  PYREON_NODE="\${PYREON_NODE:-\${NODE_BINARY:-}}"
fi
if [[ -n "\${PYREON_NODE:-}" ]]; then
  pyreon_named="\${PYREON_NODE}"
  PYREON_NODE="$(command -v "\${pyreon_named}" || true)"
  if [[ -z "\${PYREON_NODE}" ]]; then
    echo "error: [Pyreon] no node to run @pyreon/native-cli with: \${pyreon_named} is not executable. \${pyreon_node_help}" >&2
    exit 1
  fi
  pyreon_major="$(pyreon_node_major "\${PYREON_NODE}")"
  if [[ -z "\${pyreon_major}" || "\${pyreon_major}" -lt "\${pyreon_node_min}" ]]; then
    echo "error: [Pyreon] \${PYREON_NODE} is Node \${pyreon_major:-unknown}; @pyreon/native-cli needs Node \${pyreon_node_min} or newer. \${pyreon_node_help}" >&2
    exit 1
  fi
else
  pyreon_too_old=""
  for pyreon_candidate in \\
    "$(command -v node || true)" \\
${SHELL_NODE_LOCATIONS}; do
    if [[ -n "\${pyreon_candidate}" && -f "\${pyreon_candidate}" && -x "\${pyreon_candidate}" ]]; then
      pyreon_major="$(pyreon_node_major "\${pyreon_candidate}")"
      if [[ -n "\${pyreon_major}" && "\${pyreon_major}" -ge "\${pyreon_node_min}" ]]; then
        PYREON_NODE="\${pyreon_candidate}"
        break
      fi
      pyreon_too_old="\${pyreon_too_old} \${pyreon_candidate} (Node \${pyreon_major:-unknown})"
    fi
  done
  if [[ -z "\${PYREON_NODE:-}" && -n "\${pyreon_too_old}" ]]; then
    echo "error: [Pyreon] found only a node older than \${pyreon_node_min}:\${pyreon_too_old}. @pyreon/native-cli needs Node \${pyreon_node_min} or newer. \${pyreon_node_help}" >&2
    exit 1
  fi
  if [[ -z "\${PYREON_NODE:-}" ]]; then
    echo "error: [Pyreon] no node to run @pyreon/native-cli with: none on PATH or in the usual install locations. \${pyreon_node_help}" >&2
    exit 1
  fi
fi
pyreon_native() {
  "\${PYREON_NODE}" "\${pyreon_cli_dir}/node_modules/@pyreon/native-cli/bin/pyreon-native.js" "$@"
}
`

/**
 * The last lines of the scaffold's `scripts/build-ios.sh`. XcodeGen lists the files of a `type: group` source when
 * `xcodegen generate` runs, not when Xcode builds, so a file this build's staging added or removed (a new `.tsx`, a
 * Pyreon package installed or removed) is invisible to the build that staged it: Xcode would fail later on a missing
 * type or a missing input file without saying why. Inside an Xcode build (`PROJECT_FILE_PATH` set) this compares
 * the three staged groups with the generated project and names the one command that fixes a difference. Outside
 * Xcode (`npm run build:ios`, and `xcodegen generate` running the script as its `preGenCommand`) it does nothing.
 * Plain `index`/`substr` awk, no regex, so it reads the same under BSD and GNU awk.
 */
export const SH_XCODE_PROJECT_CURRENT = `# Xcode lists the files of ios/generated, ios/PyreonNative and ios/WebContent (subfolders
# included) when \`xcodegen generate\` runs, not when it builds. A file this run added or
# removed (a new .tsx, a Pyreon package installed or removed) cannot take part in this
# build, so name the command that fixes it instead of failing later on a missing type.
if [[ -n "\${PROJECT_FILE_PATH:-}" && -f "\${PROJECT_FILE_PATH}/project.pbxproj" ]]; then
  pbxproj="\${PROJECT_FILE_PATH}/project.pbxproj"
  stale=""
  for group in generated PyreonNative WebContent; do
    dir="\${PROJECT_DIR}/ios/\${group}"
    # The project's files under the group, as paths relative to it: every PBXGroup's
    # children, walked from the group whose path is this folder (a PBXVariantGroup, a
    # localized file, lists one file per language).
    listed="$(awk -v top="\${group}" '
      function label(line,   s, e) { s = index(line, "/* "); e = index(line, " */"); return (s && e > s) ? substr(line, s + 3, e - s - 3) : "" }
      function walk(id, prefix,   n, kids, i, k, m, langs, j) {
        n = split(children[id], kids, " ")
        for (i = 1; i <= n; i++) {
          k = kids[i]
          if (k in isgroup) walk(k, prefix ((k in folder) ? folder[k] : name[k]) "/")
          else if (k in variant) {
            # A localized file (en.lproj/X.strings, fr.lproj/X.strings): one entry per language.
            m = split(children[k], langs, " ")
            for (j = 1; j <= m; j++) print prefix file(langs[j])
          }
          else print prefix file(k)
        }
      }
      function file(id) { return (id in refpath) ? refpath[id] : name[id] }
      index($0, "isa = PBXFileReference;") { p = $0; sub(/.* path = /, "", p); sub(/;.*/, "", p); gsub(/"/, "", p); refpath[$1] = p; next }
      !cur && substr($0, 1, 2) == "\\t\\t" && substr($0, 3, 1) != "\\t" && substr($0, length($0) - 2) == "= {" { cur = $1; name[cur] = label($0); next }
      cur && $0 == "\\t\\t};" { cur = ""; inkids = 0; next }
      cur && index($0, "isa = PBXGroup;") { isgroup[cur] = 1 }
      cur && index($0, "isa = PBXVariantGroup;") { variant[cur] = 1 }
      cur && index($0, "children = (") { inkids = 1; next }
      cur && inkids && index($0, ");") { inkids = 0; next }
      cur && inkids { name[$1] = label($0); children[cur] = children[cur] " " $1; next }
      cur && index($0, "\\tpath = ") { p = $0; sub(/^[ \\t]*path = /, "", p); sub(/;$/, "", p); gsub(/"/, "", p); folder[cur] = p }
      END { for (id in isgroup) if (folder[id] == top) walk(id, "") }
    ' "\${pbxproj}")"
    on_disk=""
    if [[ -d "\${dir}" ]]; then
      on_disk="$(cd "\${dir}" && find . -type f ! -name '.*' | sed 's#^\\./##' | sort)"
    fi
    while IFS= read -r f; do
      if [[ -z "\${f}" ]] || grep -qxF -- "\${f}" <<< "\${listed}"; then continue; fi
      # A listed folder-like file (an .xcassets, a .bundle) covers what is inside it.
      covered=""
      while IFS= read -r l; do
        if [[ -n "\${l}" && -d "\${dir}/\${l}" && "\${f}" == "\${l}/"* ]]; then covered=1; break; fi
      done <<< "\${listed}"
      if [[ -z "\${covered}" ]]; then stale="\${stale} ios/\${group}/\${f} (new)"; fi
    done <<< "\${on_disk}"
    while IFS= read -r f; do
      if [[ -n "\${f}" && ! -e "\${dir}/\${f}" ]]; then stale="\${stale} ios/\${group}/\${f} (removed)"; fi
    done <<< "\${listed}"
  done
  if [[ -n "\${stale}" ]]; then
    echo "error: [Pyreon] The Xcode project is older than the files this build staged:\${stale}. Xcode lists these files when the project is generated, so this build cannot use them. Run: cd ios && xcodegen generate (it re-stages first), then build again." >&2
    exit 1
  fi
fi
`

const RESERVED_SCHEMES = new Set([
  'http',
  'https',
  'file',
  'ftp',
  'data',
  'javascript',
  'mailto',
  'tel',
  'sms',
  'about',
  'blob',
  'ws',
  'wss',
])

/**
 * A URL scheme must match RFC 3986 (`ALPHA *( ALPHA / DIGIT / "+" / "-" / "." )`); lower-cased, because
 * Android matches the scheme case-sensitively and iOS lower-cases it.
 */
export function validateScheme(scheme: string): string {
  const s = scheme.trim().toLowerCase()
  if (!/^[a-z][a-z0-9+.-]*$/.test(s)) {
    throw new Error(
      `[create-multiplatform] invalid URL scheme "${scheme}" — it must start with a letter and contain only letters, digits, "+", "-" or "." (for example "myapp").`,
    )
  }
  if (RESERVED_SCHEMES.has(s)) {
    throw new Error(
      `[create-multiplatform] "${s}" is not a valid app URL scheme — it belongs to the platform or to web links. Pick a scheme unique to your app (for example "myapp").`,
    )
  }

  return s
}

/** The scheme an app gets when none is chosen: its identifier, prefixed when that does not start with a letter. */
export function defaultScheme(leaf: string): string {
  return /^[a-z]/.test(leaf) ? leaf : `app${leaf}`
}

/** `my-app` → `MyApp` (PascalCase; used for the Swift struct + display name). */
export function toPascalCase(name: string): string {
  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('')
}

/** `My-App` → `myapp` (lowercased, separators stripped) — a valid Android
 *  package segment + bundle-id leaf. */
export function toIdentifierLeaf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Build the full file tree for a new multiplatform project. Returns the
 * files in a stable order; the CLT writes each one under the target dir.
 */
/**
 * Android backup rules for the file `useSecureStorage` (and `@pyreon/auth`) keep their encrypted secrets in:
 * `pyreon_secure.xml`, the app-private preferences `KeystoreSecureBackend` writes. Its key is in the Android
 * Keystore, which is never in a backup or a device-to-device transfer, so a copied file could not be decrypted
 * anywhere else; excluding it keeps the ciphertext off backup servers and new devices too. An exclude with no
 * include keeps everything else in the backup, as `allowBackup="true"` alone did. Exported for the example-host
 * test, which holds the example apps to the same rules.
 */
export const ANDROID_BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- android:fullBackupContent (Android 11 and below). Everything is backed up
     except useSecureStorage's encrypted file: its Keystore key never leaves the
     device, so a copy is undecryptable anywhere else. -->
<full-backup-content>
    <exclude domain="sharedpref" path="pyreon_secure.xml" />
</full-backup-content>
`

export const ANDROID_DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- android:dataExtractionRules (Android 12 and above). Everything is backed up
     and transferred except useSecureStorage's encrypted file: its Keystore key
     never leaves the device, so a copy is undecryptable anywhere else. -->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="sharedpref" path="pyreon_secure.xml" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="sharedpref" path="pyreon_secure.xml" />
    </device-transfer>
</data-extraction-rules>
`

export function buildScaffold(opts: ScaffoldOptions): FileSpec[] {
  const name = opts.name.trim()
  if (name.length === 0) throw new Error('[create-multiplatform] project name is required')
  const pascal = toPascalCase(name)
  const leaf = toIdentifierLeaf(name)
  const androidPkg = `com.example.${leaf}`
  const androidPkgPath = androidPkg.replace(/\./g, '/')
  const bundleId = `com.example.${pascal}`
  const scheme = validateScheme(opts.scheme ?? defaultScheme(leaf))

  const files: FileSpec[] = []
  const add = (path: string, content: string) => files.push({ path, content })

  // ── Shared source — the ONE file all three targets render ────────────────
  add(
    'src/App.tsx',
    `// The single source for web, iOS, and Android. Uses the canonical
// @pyreon/primitives vocabulary — the web build auto-imports the DOM
// runtimes; PMTC compiles the same tags to SwiftUI (iOS) + Compose
// (Android) via its canonical-primitives table.

import { Stack, Text, Button } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function App() {
  const count = signal(0)

  return (
    <Stack
      gap="md"
      align="center"
    >
      <Text data-testid="count">{count()}</Text>
      <Button
        data-testid="increment"
        onPress={() => count.set(count() + 1)}
      >
        Increment
      </Button>
    </Stack>
  )
}
`,
  )

  add(
    '.maestro/counter.yaml',
    `# One flow, both platforms: data-testid becomes the iOS accessibility
# identifier and the Android resource id, so \`id:\` selects identically.
appId: ${bundleId}
---
- launchApp:
    clearState: true
- assertVisible:
    id: count
    text: '0'
- tapOn:
    id: increment
- tapOn:
    id: increment
- assertVisible:
    id: count
    text: '2'
`,
  )

  // ── Web target ───────────────────────────────────────────────────────────
  add(
    '.gitignore',
    `node_modules/
dist/
# Android build output + local SDK pin
android/.gradle/
android/build/
android/app/build/
android/local.properties
# iOS generated project + build output
ios/*.xcodeproj/
ios/build/
# Wiring regenerated on every build by \`pyreon-native wire --ios-out\`:
# staged co-located Swift, and links to wherever this install put the
# SwiftPM runtimes. Both are derived from node_modules, so committing them
# would pin one machine's install layout into the repo.
ios/PyreonNative/
ios/PyreonPackages/
# Per-machine node location for Xcode build phases (NODE_BINARY=…), read by the scripts.
ios/.xcode.env.local
# The Android half, written by \`pyreon-native wire --android-out\` each time
# Gradle configures the app module: resolved source roots (absolute paths), and
# the artifacts and R8 rules of the capabilities the source uses.
android/app/pyreon-native.srcdirs
android/app/pyreon-native.dependencies
android/app/pyreon-native-rules.pro
# Release signing material — self-generated by
# scripts/ensure-release-keystore.sh, NEVER committed (a real upload key
# drops into the same two files; keep them out of git either way).
android/release.keystore
android/keystore.properties
# Crash symbols retained by every release build (R8 mapping.txt, iOS dSYMs) —
# build output: archive them with each release you ship, do not commit them.
symbols/
# Written into the project root by Pyreon tooling (regenerated, never source):
# @pyreon/vite-plugin's AI context map and dev perf hints for the LSP, and the
# temporary server entries a @pyreon/zero SSG/SSR build writes and removes.
.pyreon/
.pyreon-lpih.json
__pyreon-zero-ssg-entry*.js
__pyreon-zero-ssr-entry*.js
`,
  )
  add(
    'package.json',
    jsonFile(
      {
        name,
        version: '0.0.0',
        private: true,
        type: 'module',
        scripts: {
          dev: 'vite',
          build: 'vite build',
          preview: 'vite preview',
          lint: 'oxlint && pyreon-lint .',
          format: 'oxfmt',
          // Formatter first, then the lint fixes: they only ADD blank lines
          // between statements, which the formatter keeps, so one pass is stable.
          fix: 'oxfmt && oxlint --fix && pyreon-lint --fix .',
          'build:ios': 'bash scripts/build-ios.sh',
          'build:android': 'bash scripts/build-android.sh',
          // Release lane: self-signed keystore (credential-free — Play App
          // Signing re-signs uploads) + a signed, R8-minified release APK.
          // On-device E2E: build, install and launch via pyreon-native dev --once,
          // then run the Maestro flows in .maestro/ (https://maestro.dev).
          'e2e:ios': 'pyreon-native dev --target=ios --once && maestro test .maestro',
          'e2e:android': 'pyreon-native dev --target=android --once && maestro test .maestro',
          'release:keystore': 'bash scripts/ensure-release-keystore.sh',
          'release:android': 'bash scripts/ensure-release-keystore.sh && cd android && gradle assembleRelease',
          // Device-SDK archive (unsigned) + its dSYM retained under symbols/ios/.
          'release:ios': 'bash scripts/archive-ios.sh',
        },
        dependencies: {
          '@pyreon/core': PYREON_DEP_RANGE,
          '@pyreon/primitives': PYREON_DEP_RANGE,
          '@pyreon/reactivity': PYREON_DEP_RANGE,
          '@pyreon/runtime-dom': PYREON_DEP_RANGE,
        },
        // Sorted by name, as the formatter sorts package.json dependency maps.
        devDependencies: {
          '@pyreon/lint': PYREON_DEP_RANGE,
          // Started by `.mcp.json` for the project's AI assistant — the local
          // install keeps the server's API reference on the app's version.
          '@pyreon/mcp': PYREON_DEP_RANGE,
          '@pyreon/native-cli': PYREON_DEP_RANGE,
          // Native runtimes — installed into node_modules so the iOS
          // SPM project (project.yml `packages:`) and the Android Gradle
          // source-sets reference them by node_modules path. The emitted
          // Swift `import PyreonRuntime`/`PyreonRouter` + Kotlin
          // `PyreonReactivity`/`PyreonFetch`/… resolve against these.
          '@pyreon/native-router-kotlin': PYREON_DEP_RANGE,
          '@pyreon/native-router-swift': PYREON_DEP_RANGE,
          '@pyreon/native-runtime-kotlin': PYREON_DEP_RANGE,
          '@pyreon/native-runtime-swift': PYREON_DEP_RANGE,
          '@pyreon/vite-plugin': PYREON_DEP_RANGE,
          // The readable setup's other two halves: oxlint (size limits, via
          // `.oxlintrc.json` extending `@pyreon/lint/oxlint/readable.json`)
          // and oxfmt (formatting, via `oxfmt.config.ts`).
          oxfmt: '^0.78.0',
          oxlint: '^1.93.0',
          typescript: '^6.0.3',
          vite: VITE_RANGE,
        },
      },
    ),
  )
  // A multiplatform app's shared source has to survive THREE targets, and the
  // `portable` rule group is the only thing that says so before a build does.
  // It is opt-in — correctly, since it is noise in a web-only project — which
  // means a scaffolder that ships no config at all hands you a native app with
  // the native rules switched off. The `groups` key is also the shape worth
  // showing: one line moves a whole tier, so an app states its platform story
  // in config rather than rule by rule.
  //
  // `portablePaths` is not optional decoration. FIVE of the portable rules
  // fire on NOTHING until told which files must travel — deliberately,
  // because run unscoped it produces thousands of findings in code entitled to
  // the whole language, and "which files reach iOS and Android" cannot be
  // inferred from a file's contents. A scaffolder is the one caller that knows
  // the answer, having just created `src/`. Without this the group key looks
  // like it enabled something and enables nothing.
  //
  // `warn`, not `error`, to match how PMTC itself reports an out-of-subset
  // construct: it names the shape and keeps going.
  add(
    '.pyreonlintrc.json',
    jsonFile(
      {
        $schema: 'node_modules/@pyreon/lint/schema/pyreonlintrc.schema.json',
        // `readable` adds the blank-line, component-section, JSX-depth and
        // ternary rules; block padding is the strict tier's spacing rule, on
        // here because new code pays nothing for it.
        preset: ['recommended', 'readable'],
        groups: { portable: 'warn' },
        rules: { 'pyreon/padding-around-multiline-blocks': 'warn' },
        // Shared, not per-rule: FIVE portable rules need to know which files
        // must lower, and listing them one by one makes this config a
        // hand-maintained subset of the rule registry — a sixth portable rule
        // would then be silently inert here.
        settings: { portablePaths: ['src/'] },
      },
    ),
  )
  add(
    '.oxlintrc.json',
    jsonFile(
      {
        $schema: './node_modules/oxlint/configuration_schema.json',
        extends: ['./node_modules/@pyreon/lint/oxlint/readable.json'],
        ignorePatterns: ['dist', 'ios', 'android'],
      },
    ),
  )
  add(
    'oxfmt.config.ts',
    `// Formatting: Pyreon's house style, sorted imports, one JSX attribute per line
// when a tag wraps. Blank lines between statements are @pyreon/lint's job
// (\`bun run fix\`); the formatter keeps them.
export { readableStrict as default } from '@pyreon/lint/oxfmt'
`,
  )
  // Editor: recommend the oxc extension (oxfmt + oxlint) and run the fixes on
  // save. Inert in every other editor; the same files create-zero writes.
  add(
    '.vscode/extensions.json',
    `{
  "recommendations": ["oxc.oxc-vscode"]
}
`,
  )
  add(
    '.vscode/settings.json',
    `{
  // oxfmt formats on save (oxfmt.config.ts); the fix-all actions add the
  // readable blank lines (@pyreon/lint) and apply oxlint's fixes.
  "editor.defaultFormatter": "oxc.oxc-vscode",
  "editor.formatOnSave": true,
  "editor.codeActionsOnSave": {
    "source.fixAll.oxc": "explicit",
    "source.fixAll.pyreon": "explicit"
  }
}
`,
  )
  add(
    'index.html',
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1.0"
    />
    <title>${pascal} — Web</title>
  </head>
  <body>
    <div
      id="app"
      data-testid="app-root"
    ></div>
    <script
      type="module"
      src="/src/entry-web.tsx"
    ></script>
  </body>
</html>
`,
  )
  add(
    'vite.config.ts',
    `import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon()],
})
`,
  )
  add(
    'src/entry-web.tsx',
    `// Web entry — boots the shared App into #app via @pyreon/runtime-dom.
import { mount } from '@pyreon/runtime-dom'

import { App } from './App'

const root = document.getElementById('app')
if (root === null) throw new Error('#app element missing from index.html')
mount(App, root)
`,
  )
  add(
    'tsconfig.json',
    jsonFile(
      {
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'preserve',
          jsxImportSource: '@pyreon/core',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        include: ['src', 'vite.config.ts'],
      },
    ),
  )

  // ── iOS target (XcodeGen) ─────────────────────────────────────────────────
  add('version.xcconfig', VERSION_XCCONFIG)
  add(
    'ios/project.yml',
    `# XcodeGen project spec. Run \`xcodegen generate\` here, then open the
# generated .xcodeproj. The preBuildScript compiles src/App.tsx → Swift
# before each Xcode build (idempotent).

name: ${pascal}

options:
  bundleIdPrefix: com.example
  deploymentTarget:
    iOS: '17.0'
  # Stage everything this spec lists (the SwiftPM links in PyreonPackages, the co-located
  # Swift in PyreonNative, generated/ and WebContent) BEFORE XcodeGen reads it, so
  # \`xcodegen generate\` alone works on a fresh clone and picks up a package installed
  # since the last generate. XcodeGen runs this from ios/, ahead of spec validation.
  preGenCommand: bash ../scripts/build-ios.sh

# Pyreon native runtimes as local SPM packages. The paths are LINKS that
# \`pyreon-native wire --ios-out\` points at wherever the install actually put
# the packages — a hardcoded ../node_modules/... only exists in a flat
# install, and under hoisting or pnpm xcodegen fails the spec outright with
# \`Invalid local package\`. A constant path here plus a resolved link on disk
# is what makes both layouts work. The emitted generated/App.swift's
# \`import PyreonRuntime\` / \`import PyreonRouter\` resolve against these.
packages:
  PyreonRuntime:
    path: PyreonPackages/native-runtime-swift
  PyreonRouter:
    path: PyreonPackages/native-router-swift

targets:
  ${pascal}:
    type: application
    platform: iOS
    deploymentTarget: '17.0'
    # XcodeGen reads \`preBuildScripts\` ONLY on a target. At the project root
    # it is accepted without error and silently produces zero script phases,
    # so Xcode would never recompile src/ (tests/scaffold-xcodegen.test.ts
    # asserts the generated .pbxproj, not just this YAML).
    preBuildScripts:
      # SRCROOT is the .xcodeproj dir (ios/); scripts/ lives at the project
      # root, one level up.
      - script: |
          bash "\${SRCROOT}/../scripts/build-ios.sh"
        name: '[Pyreon] Compile src/App.tsx → generated/App.swift'
        runOnlyWhenInstalling: false
        basedOnDependencyAnalysis: false
    dependencies:
      - package: PyreonRuntime
      - package: PyreonRouter
    sources:
      - path: Sources
        type: group
      - path: generated
        type: group
        optional: true
      # Co-located Swift from feature packages (@pyreon/form, /store, ...),
      # staged here by \`pyreon-native wire --ios-out\` (preGenCommand and every
      # build). One fixed group keeps the path constant; XcodeGen lists its FILES
      # at generate time, so after installing or removing a Pyreon package run
      # \`xcodegen generate\` again (the build names it when the list is stale).
      - path: PyreonNative
        type: group
        optional: true
      # WebView viz bundle (\`web/\` → \`pyreon-native stage-web\`). A
      # \`type: group\` flattens the staged html/js/css into the app
      # bundle's resource root, so PyreonWebView's
      # \`Bundle.main.url(forResource:)\` resolves \`<WebView src="…">\`.
      - path: WebContent
        type: group
        optional: true
    # The app's ONE version source (../version.xcconfig, shared with the
    # Android build): its MARKETING_VERSION / CURRENT_PROJECT_VERSION become
    # CFBundleShortVersionString / CFBundleVersion below.
    configFiles:
      Debug: ../version.xcconfig
      Release: ../version.xcconfig
    info:
      path: Info.plist
      properties:
        CFBundleShortVersionString: $(MARKETING_VERSION)
        # Inbound deep links: \`${scheme}://…\` opens the app (PyreonDeepLink forwards it to the router).
        CFBundleURLTypes:
          - CFBundleURLName: ${bundleId}
            CFBundleURLSchemes:
              - ${scheme}
        CFBundleVersion: $(CURRENT_PROJECT_VERSION)
        LSRequiresIPhoneOS: true
        UILaunchScreen: {}
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: ${bundleId}
        SWIFT_VERSION: '5.0'
        CODE_SIGN_STYLE: Automatic
`,
  )
  add(
    // NOT "App.swift" — the emitted component file is generated/App.swift
    // (src/App.tsx → App.swift); two files named App.swift in one target
    // is a Swift compile error ("filename used twice").
    'ios/Sources/Main.swift',
    `// @main entry point. SwiftUI App protocol — the canonical iOS entrypoint.
import SwiftUI
import PyreonRouter

// \`SwiftUI.App\` (fully qualified) — the emitted component from
// src/App.tsx is \`struct App: View\`, which shadows the bare \`App\`
// protocol name in this module; without the qualifier this conformance
// would resolve to that struct (a non-protocol type) and fail.
@main
struct ${pascal}App: SwiftUI.App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                // Inbound deep links: a custom-scheme URL (\`${scheme}://item/42\`) and a universal link both
                // land here. Only the PATH is used, so the router opens at \`/item/42\`. Safe with no
                // route configured: a link that matches nothing falls through to the router's not-found.
                .onOpenURL { PyreonDeepLink.receive($0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { PyreonDeepLink.receive(url) }
                }
        }
    }
}
`,
  )
  add(
    'ios/Sources/ContentView.swift',
    `// Root view — mounts the Pyreon-emitted App() from generated/App.swift
// (produced by scripts/build-ios.sh running \`pyreon-native build\`).
import SwiftUI

struct ContentView: View {
    var body: some View {
        App()
    }
}
`,
  )
  add(
    'ios/Info.plist',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleExecutable</key>
    <string>$(EXECUTABLE_NAME)</string>
    <key>CFBundleIdentifier</key>
    <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
    <key>CFBundleName</key>
    <string>$(PRODUCT_NAME)</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>$(MARKETING_VERSION)</string>
    <key>CFBundleVersion</key>
    <string>$(CURRENT_PROJECT_VERSION)</string>
    <key>CFBundleURLTypes</key>
    <array>
        <dict>
            <key>CFBundleURLName</key>
            <string>${bundleId}</string>
            <key>CFBundleURLSchemes</key>
            <array>
                <string>${scheme}</string>
            </array>
        </dict>
    </array>
    <key>LSRequiresIPhoneOS</key>
    <true/>
    <!-- A page hosted in <WebView> can ask for the location, camera or
         microphone. WebKit prompts per site, but only once the APP may ask: add
         the usage string for each capability your hosted pages use. Not added by
         default, since App Review rejects a usage string the app has no use for.
         (A file input needs no usage string to pick from the photo library or
         Files.)
    <key>NSLocationWhenInUseUsageDescription</key>
    <string>Pages shown in the app can use your location.</string>
    <key>NSCameraUsageDescription</key>
    <string>Pages shown in the app can use the camera.</string>
    <key>NSMicrophoneUsageDescription</key>
    <string>Pages shown in the app can use the microphone.</string>
    -->
    <key>UILaunchScreen</key>
    <dict/>
    <key>UISupportedInterfaceOrientations</key>
    <array>
        <string>UIInterfaceOrientationPortrait</string>
    </array>
</dict>
</plist>
`,
  )
  add(
    'scripts/build-ios.sh',
    `#!/usr/bin/env bash
# Compile src/App.tsx → ios/generated/App.swift via pyreon-native.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "\${SCRIPT_DIR}/.." && pwd)"
${SH_REQUIRE_NATIVE_CLI}${SH_RESOLVE_NODE}mkdir -p "\${PROJECT_DIR}/ios/generated"
# Point the Xcode project at this install's real layout: co-located Swift
# staged into ios/PyreonNative, the SwiftPM runtimes linked into
# ios/PyreonPackages. Both are constant paths in project.yml, so hoisted and
# pnpm installs work. Runs before the compile so a package installed since the
# last build is present for this one.
# --app is explicit: Xcode runs this phase with cwd = ios/, which has no
# package.json, so wire's cwd-based app-root discovery would exit 1.
pyreon_native wire --app="\${PROJECT_DIR}" --ios-out="\${PROJECT_DIR}/ios"

pyreon_native build --target=ios --source="\${PROJECT_DIR}/src" --out="\${PROJECT_DIR}/ios/generated"
# Asset pipeline: shared assets/ → Assets.xcassets (skipped when empty).
if [[ -d "\${PROJECT_DIR}/assets" ]]; then
  pyreon_native assets --target=ios --source="\${PROJECT_DIR}/assets" --out="\${PROJECT_DIR}/ios"
fi
# WebView viz bundle: shared web/ → ios/WebContent (skipped when empty).
if [[ -d "\${PROJECT_DIR}/web" ]]; then
  pyreon_native stage-web --target=ios --source="\${PROJECT_DIR}/web" --out="\${PROJECT_DIR}/ios"
fi
${SH_XCODE_PROJECT_CURRENT}`,
  )

  add(
    'scripts/archive-ios.sh',
    `#!/usr/bin/env bash
# Device-SDK archive + crash-symbol retention. \`xcodebuild archive\` writes the
# dSYM into the .xcarchive, which the next archive replaces — so the one file
# that makes a release crash readable is gone by the following release. This
# copies it to symbols/ios/<CFBundleShortVersionString>-<CFBundleVersion>/,
# where \`pyreon-native symbolicate\` looks (it matches the dSYM UUID the
# crash report carries). Archive symbols/ with every release you ship.
#
# Unsigned (CODE_SIGNING_ALLOWED=NO): signing needs your Apple Developer
# account. Export a signed .ipa from the archive with
# \`xcodebuild -exportArchive\` once you have one — the dSYM retained here is
# the same, because export does not recompile.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "\${SCRIPT_DIR}/.." && pwd)"
cd "\${PROJECT_DIR}"
# project.yml's preGenCommand runs scripts/build-ios.sh before XcodeGen reads the spec.
(cd ios && xcodegen generate)

ARCHIVE="ios/build/${pascal}.xcarchive"
rm -rf "\${ARCHIVE}"
xcodebuild archive \\
  -project ios/${pascal}.xcodeproj \\
  -scheme ${pascal} \\
  -destination 'generic/platform=iOS' \\
  -archivePath "\${ARCHIVE}" \\
  DEBUG_INFORMATION_FORMAT=dwarf-with-dsym \\
  CODE_SIGNING_ALLOWED=NO | tail -3

APP="\${ARCHIVE}/Products/Applications/${pascal}.app"
DSYM="\${ARCHIVE}/dSYMs/${pascal}.app.dSYM"
test -d "\${DSYM}" || { echo "[pyreon] no dSYM in the archive"; exit 1; }
VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "\${APP}/Info.plist")"
BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "\${APP}/Info.plist")"
DEST="symbols/ios/\${VERSION}-\${BUILD}"
rm -rf "\${DEST}" && mkdir -p "\${DEST}"
cp -R "\${DSYM}" "\${DEST}/"
# The retained dSYM must be THIS binary's: same LC_UUID.
BIN_UUID="$(dwarfdump --uuid "\${APP}/${pascal}" | awk '{print $2}')"
DSYM_UUID="$(dwarfdump --uuid "\${DEST}/${pascal}.app.dSYM" | awk '{print $2}')"
[ "\${BIN_UUID}" = "\${DSYM_UUID}" ] || { echo "[pyreon] dSYM UUID \${DSYM_UUID} != binary \${BIN_UUID}"; exit 1; }
echo "[pyreon] archived; dSYM \${DSYM_UUID} retained in \${DEST}"
`,
  )

  // ── Android target (Gradle) ───────────────────────────────────────────────
  add(
    'android/settings.gradle.kts',
    `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "${pascal}"
include(":app")
`,
  )
  add(
    'android/build.gradle.kts',
    `// AGP 9 runs Kotlin itself ("built-in Kotlin"), so there is no
// kotlin("android") plugin. The Compose compiler plugin must match the Kotlin
// Gradle plugin exactly, so KGP is pinned on the classpath to the same version.
buildscript {
    dependencies {
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
    }
}

plugins {
    id("com.android.application") version "9.5.1" apply false
    // The Pyreon Kotlin runtime sources use @Serializable (useFetch /
    // loader payloads); the app module applies this plugin, so its
    // version must be declared (apply false) at the root or Gradle can't
    // resolve "org.jetbrains.kotlin.plugin.serialization".
    kotlin("plugin.serialization") version "2.4.21" apply false
}
`,
  )
  add(
    'android/gradle.properties',
    `org.gradle.jvmargs=-Xmx4g -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
`,
  )
  add(
    'android/app/build.gradle.kts',
    `// java.util.Properties by explicit import — inside android {} the bare
// \`java\` resolves to Gradle's JavaPluginExtension accessor, shadowing the
// package root (\`Unresolved reference 'util'\`).
import com.android.build.api.artifact.SingleArtifact
import java.util.Properties

plugins {
    id("com.android.application")
    kotlin("plugin.serialization")
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
}

${GRADLE_VERSION_READER}
${GRADLE_NATIVE_WIRING}
android {
    namespace = "${androidPkg}"
    compileSdk = 37
    defaultConfig {
        applicationId = "${bundleId}"
        minSdk = 26
        targetSdk = 36
        versionCode = pyreonVersionCode()
        versionName = pyreonVersion("MARKETING_VERSION")
    }
    buildFeatures { compose = true }
    // Production release build: R8 minify + shrink (the Play Store path).
    // The Pyreon Kotlin runtime uses kotlinx-serialization (useFetch /
    // loader payloads), which ships its OWN R8 keep rules
    // (META-INF/.../kotlinx-serialization-r8.pro, auto-applied), so the
    // framework's @Serializable types survive minification with no manual
    // rules — verified by a real \`gradle assembleRelease\` of a useFetch
    // app. Add app-specific keep rules to proguard-rules.pro.
    // Release SIGNING: a release build that cannot be signed cannot be
    // INSTALLED, so an unsigned assembleRelease proves compilation and
    // nothing more. \`bash scripts/ensure-release-keystore.sh\` generates a
    // SELF-SIGNED keystore + android/keystore.properties (both
    // gitignored) — Play App Signing re-signs store uploads, so the
    // local key proves the full sign→install→run path credential-free;
    // a real upload key drops into the same properties shape.
    signingConfigs {
        create("release") {
            val props = rootProject.file("keystore.properties")
            if (props.exists()) {
                val ks = Properties().apply { props.inputStream().use { load(it) } }
                storeFile = rootProject.file(ks.getProperty("storeFile"))
                storePassword = ks.getProperty("storePassword")
                keyAlias = ks.getProperty("keyAlias")
                keyPassword = ks.getProperty("keyPassword")
            }
            // Missing keystore.properties → assembleRelease fails LOUDLY
            // at the signing step. Never falls back to the debug key.
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.getByName("release")
            // Test-APK-only rules: androidx.test references compile-only
            // errorprone annotations R8 error-flags when the androidTest APK
            // is minified under testBuildType=release.
            testProguardFiles("proguard-test-rules.pro")
            // Runner-startup keep, applied ONLY in the release-test lane —
            // the shipping config never sees it (see the .pro file header).
            if (project.hasProperty("pyreonReleaseTests")) {
                proguardFile("proguard-releasetest-keep.pro")
            }
            // R8 rules of the Pyreon capabilities this app USES (written by
            // pyreon-native wire with the dependencies file), so a capability's
            // keep rules arrive with its code instead of by hand.
            if (file("pyreon-native-rules.pro").exists()) {
                proguardFile("pyreon-native-rules.pro")
            }
        }
    }
    // \`gradle -PpyreonReleaseTests connectedCheck\` re-runs the app's
    // instrumented tests against the SIGNED, R8-MINIFIED release build
    // (same-certificate instrumentation makes a non-debuggable app
    // testable) — the artifact a user would install, not the debug twin.
    testBuildType = if (project.hasProperty("pyreonReleaseTests")) "release" else "debug"
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // The Pyreon Kotlin runtimes ship source-only via npm (no AAR): their source roots,
    // resolved by pyreon-native wire above, are extra Kotlin source directories.
    sourceSets {
        getByName("main") {
            kotlin {
                directories.addAll(pyreonKotlinSrcDirs)
            }
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.09.00"))
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material")
    implementation("androidx.compose.runtime:runtime-saveable")
    // Required by the Pyreon Kotlin runtime sources (srcDir above):
    // useFetch/loader need kotlinx-serialization + coroutines; storage needs core-ktx.
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.core:core-ktx:1.19.1")
    // useBiometrics — PyreonBiometricsAndroid.kt (BiometricManager + BiometricPrompt).
    implementation("androidx.biometric:biometric:1.1.0")
    // Artifacts the Pyreon capabilities this app USES need beyond the set above
    // (useBackgroundTasks → WorkManager, …), written by pyreon-native wire beside
    // pyreon-native.srcdirs. An app that uses none adds nothing.
    val pyreonNativeDeps = file("pyreon-native.dependencies")
    if (pyreonNativeDeps.exists()) {
        pyreonNativeDeps.readLines()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .forEach { implementation(it) }
    }
    // <Icon> emit references Icons.Filled.* at compile time (core set).
    implementation("androidx.compose.material:material-icons-core")
    // Remote <Image src="http…"> → Coil's AsyncImage.
    implementation("io.coil-kt.coil3:coil-compose:3.6.3")
    // Coil 3 has no network fetcher by default: without this an http(s)
    // model renders nothing. Rides the okhttp artifact this file declares.
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    // okhttp — PyreonWebSocketOkHttp.kt / PyreonHttpOkHttp.kt (runtime srcDir
    // above) import okhttp3; the srcDir compiles ALL runtime sources, so the
    // artifact is required whether the app uses websockets or not. Absent
    // until the <Video> arc: the runtime gained these files after this
    // template was last touched, masked because scaffolds install the runtime
    // from npm, which lagged the workspace — the next release would have
    // shipped every scaffolded Android app broken.
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    // media3 — PyreonVideoPlayerAndroid.kt (<Video> primitive) imports
    // androidx.media3.*. Same deal; R8 strips unused classes from release.
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-ui:1.11.1")
}

// ── Crash symbols: retain each release build's R8 mapping ──
// R8 writes mapping.txt to build/outputs/mapping/release/, where the next
// build overwrites it and \`gradle clean\` deletes it, so the stack of a build
// that already shipped could never be retraced. After every release
// assemble/bundle this copies it to
// symbols/android/<versionName>-<versionCode>/mapping.txt (project root),
// where \`pyreon-native symbolicate\` looks — it matches the R8 map id the
// crashed frames carry, so the right file is found by content.
// Archive symbols/ with every release you ship; it is gitignored.
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        val output = variant.outputs.single()
        val target = output.versionName.zip(output.versionCode) { name, code ->
            rootProject.layout.projectDirectory.dir("../symbols/android/" + name + "-" + code)
        }
        val retain = tasks.register<Copy>("pyreonRetainReleaseMapping") {
            from(variant.artifacts.get(SingleArtifact.OBFUSCATION_MAPPING_FILE))
            into(target)
        }
        tasks.matching { it.name == "assembleRelease" || it.name == "bundleRelease" }
            .configureEach { finalizedBy(retain) }
    }
}

// Re-run the .tsx → .kt compile on every build (mirrors iOS preBuildScript). The
// emit lands in src/main/kotlin, a source root that never changes, so it can run
// at execution time; the native source roots are wired above, at configuration.
tasks.register<Exec>("pyreonCompile") {
    workingDir = projectDir.parentFile.parentFile
    commandLine("bash", "scripts/build-android.sh")
    // The node the configuration resolved above, so the compile does not depend on the
    // PATH Gradle was started with (Android Studio's lacks node when launched from the Dock).
    if (pyreonNode != null) environment("PYREON_NODE", pyreonNode.path)
}
tasks.named("preBuild") { dependsOn("pyreonCompile") }

// Kotlin 2.4 made the old \`kotlinOptions\` DSL an error; configure the
// Kotlin extension directly (outside android {}).
kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}
`,
  )
  add(
    'android/app/proguard-releasetest-keep.pro',
    `# Applied ONLY when -PpyreonReleaseTests is set — the SHIPPING release
# config never includes this file.
#
# Instrumentation shares the app's process, and AGP dedups every library
# both APKs use OUT of the test APK — so the test frameworks resolve
# androidx.tracing, the Kotlin stdlib, kotlinx-coroutines and compose-ui
# test hooks from the APP's classpath, where R8 SHRINKING keeps only what
# app code reaches. Building this lane on Pyreon's own TodoMVC example
# surfaced the failure one class at a time (Trace → kotlin.LazyKt →
# kotlinx.coroutines.JobKt → compose InfiniteAnimationPolicy); an
# enumerated keep list is whack-a-mole, so the TESTED build disables
# SHRINKING wholesale. Obfuscation + optimization stay ON — renamed
# reflection lookups and inlining are still exercised, and the shipped
# APK's config is untouched.
-dontshrink
`,
  )
  add(
    'android/app/proguard-test-rules.pro',
    `# R8 rules for the TEST APK only (testProguardFiles — never reaches the
# shipping release APK's config). androidx.test references error-prone's
# COMPILE-ONLY annotations, absent at runtime by design; R8 error-flags the
# missing classes when the androidTest APK is minified under
# testBuildType=release. These dontwarns are R8's own suggested rules for
# annotation-only classes — not a masked minification failure.
-dontwarn com.google.errorprone.annotations.CanIgnoreReturnValue
-dontwarn com.google.errorprone.annotations.MustBeClosed
`,
  )
  add(
    'android/app/proguard-rules.pro',
    `# R8 / ProGuard rules for the release build.
#
# The Pyreon Kotlin runtime needs NO manual rules here — its only
# reflection-sensitive base dependency is kotlinx-serialization (useFetch /
# loader payloads), which ships its own keep rules
# (META-INF/com.android.tools/r8/kotlinx-serialization-r8.pro) that R8
# applies automatically. A real \`gradle assembleRelease\` with
# minify enabled builds clean against the runtime out of the box.
#
# Add keep rules for YOUR app's own reflection / serialization here, e.g.:
#   -keep class com.example.${leaf}.model.** { *; }
`,
  )
  add(
    'android/app/src/main/AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <!-- Required the moment the shared source uses useFetch — without
         it, socket creation fails with the opaque
         \`SocketException: socket failed: EPERM\` (a real device-CI
         finding). Harmless for apps that never touch the network. -->
    <uses-permission android:name="android.permission.INTERNET" />
    <!-- A page hosted in <WebView> can ask for the location, camera or
         microphone; the runtime asks the user per site, then requests the
         permission, but ONLY one declared here (an undeclared one is denied and
         logged). Uncomment what your hosted pages use. Not declared by default:
         a permission the app never uses still has to be justified to the Play
         Store.
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    -->
    <!-- Backups keep the app's data, except useSecureStorage's encrypted file
         (pyreon_secure.xml): its key lives in the Android Keystore, which is
         never backed up or transferred, so a copy is undecryptable on any
         other device. fullBackupContent covers Android 11 and below,
         dataExtractionRules Android 12 and above (cloud backup and
         device-to-device transfer). -->
    <application
        android:label="${pascal}"
        android:allowBackup="true"
        android:fullBackupContent="@xml/backup_rules"
        android:dataExtractionRules="@xml/data_extraction_rules">
        <!-- <WebView>: a file input with "capture" opens the camera, which writes the
             photo or video through this provider (the runtime looks it up by this
             exact authority). No permission is involved. Without it, such an input
             falls back to the file picker. -->
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.pyreon.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/pyreon_webview_files" />
        </provider>
        <!-- configChanges: rotation, a dark-mode switch, a keyboard or window-size
             change would otherwise DESTROY and recreate the activity, and every
             compiler-emitted \`remember { mutableStateOf(...) }\` would start over.
             Compose recomposes in place instead (the React Native default set). -->
        <activity
            android:name="${androidPkg}.MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:configChanges="keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode"
            android:theme="@android:style/Theme.Material.Light.NoActionBar">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <!-- Inbound deep links: \`${scheme}://item/42\` opens the app (MainActivity forwards the intent to
                 PyreonDeepLink). singleTop above delivers a link to the RUNNING activity via onNewIntent
                 instead of stacking a second copy. -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${scheme}" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
  )
  add('android/app/src/main/res/xml/backup_rules.xml', ANDROID_BACKUP_RULES)
  add('android/app/src/main/res/xml/data_extraction_rules.xml', ANDROID_DATA_EXTRACTION_RULES)
  add(
    'android/app/src/main/res/xml/pyreon_webview_files.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<!-- The cache directory a <WebView> capture file input writes into (see the
     FileProvider in AndroidManifest.xml). Matches the runtime's
     cacheDir/pyreon-webview/. -->
<paths>
    <cache-path name="pyreon_webview" path="pyreon-webview/" />
</paths>
`,
  )
  add(
    `android/app/src/main/kotlin/${androidPkgPath}/MainActivity.kt`,
    `// Root activity — mounts the Pyreon-emitted App() from generated/App.kt.
package ${androidPkg}

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.fragment.app.FragmentActivity
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import com.pyreon.router.PyreonDeepLink
import ${androidPkg}.generated.App

// ComponentActivity (NOT plain android.app.Activity) — Compose's
// setContent {} is an extension on ComponentActivity; a plain Activity
// fails to resolve it (receiver type mismatch).
//
// enableEdgeToEdge(light bars): dark status- and navigation-bar icons. The bars sit
// over the window background, which the light window theme keeps light in dark mode
// too; without it the icons are white on that light strip and the clock is unreadable.
//
// The Box does two things the emitted App() cannot do for itself:
//  - FragmentActivity (a ComponentActivity subclass): useBiometrics shows
//    BiometricPrompt, which needs a fragment host.
//  - safeDrawingPadding(): on Android 15+ (API 35) apps draw edge-to-edge, so
//    without it the top of the screen sits UNDER the status bar and is hidden.
//  - testTagsAsResourceId: Compose exposes data-testid (Modifier.testTag) only
//    to its own test rules unless this is set; with it, UI Automator and so
//    Maestro can select by id: on Android exactly as on iOS.
//
// Deep links: a link that LAUNCHES the app arrives on the launch intent (onCreate); one sent to the
// running app arrives in onNewIntent (the manifest's singleTop). Both go to PyreonDeepLink, which hands
// the path to the router. The launch intent is only read on a FRESH start: after a recreate the same
// intent is still attached, and replaying it would navigate the user back to the link.
@OptIn(ExperimentalComposeUiApi::class)
class MainActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) PyreonDeepLink.receive(intent?.data)
        val bars = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        setContent {
            Box(Modifier.safeDrawingPadding().semantics { testTagsAsResourceId = true }) {
                App()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        PyreonDeepLink.receive(intent.data)
    }
}
`,
  )
  add(
    'scripts/build-android.sh',
    `#!/usr/bin/env bash
# Compile src/App.tsx → android/app/src/main/kotlin/${androidPkgPath}/generated/App.kt
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "\${SCRIPT_DIR}/.." && pwd)"
${SH_REQUIRE_NATIVE_CLI}${SH_RESOLVE_NODE}OUT="\${PROJECT_DIR}/android/app/src/main/kotlin/${androidPkgPath}/generated"
mkdir -p "\${OUT}"
# --kotlin-package stamps the generated .kt with the FQN MainActivity
# imports (\`${androidPkg}.generated.App\`); without it the emit lands in
# Kotlin's anonymous root package and the import fails to resolve.
pyreon_native build --target=android --source="\${PROJECT_DIR}/src" --out="\${OUT}" --kotlin-package=${androidPkg}.generated
# No \`pyreon-native wire\` here: Gradle needs the native Kotlin source roots while it
# CONFIGURES the build, before this script runs as the pyreonCompile task, so
# android/app/build.gradle.kts runs wire itself at configuration time.
# Asset pipeline: shared assets/ → res/drawable-* (skipped when empty).
if [[ -d "\${PROJECT_DIR}/assets" ]]; then
  pyreon_native assets --target=android --source="\${PROJECT_DIR}/assets" --out="\${PROJECT_DIR}/android/app/src/main"
fi
# WebView viz bundle: shared web/ → android assets/ (skipped when empty).
if [[ -d "\${PROJECT_DIR}/web" ]]; then
  pyreon_native stage-web --target=android --source="\${PROJECT_DIR}/web" --out="\${PROJECT_DIR}/android/app/src/main"
fi
`,
  )
  add(
    'scripts/ensure-release-keystore.sh',
    `#!/usr/bin/env bash
# Generate a SELF-SIGNED Android release keystore + android/keystore.properties
# if absent. Credential-free by design: Play App Signing re-signs store
# uploads, so a locally-generated key proves the full sign→install→run path
# without any store account; a real upload key drops into the same
# keystore.properties shape. Both outputs are gitignored. Idempotent — an
# existing keystore.properties (e.g. your real upload key) is never touched.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
cd "\${SCRIPT_DIR}/../android"

if [ -f keystore.properties ]; then
  echo "[pyreon] android/keystore.properties present — keeping it."
  exit 0
fi

# A random password PER PROJECT, kept only in the gitignored, owner-only
# keystore.properties. A fixed password shared by every scaffold would make
# any leaked release.keystore usable by anyone. It reaches keytool through
# the environment, not argv, so it never shows in a process listing.
umask 077
PYREON_KEYSTORE_PASS="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \\n')"
export PYREON_KEYSTORE_PASS
keytool -genkeypair -v -keystore release.keystore -alias pyreon-release \\
  -keyalg RSA -keysize 2048 -validity 10000 \\
  -storepass:env PYREON_KEYSTORE_PASS -keypass:env PYREON_KEYSTORE_PASS \\
  -dname "CN=Pyreon Local Release, OU=dev, O=pyreon, C=US"

cat > keystore.properties <<PROPS
storeFile=release.keystore
storePassword=\${PYREON_KEYSTORE_PASS}
keyAlias=pyreon-release
keyPassword=\${PYREON_KEYSTORE_PASS}
PROPS
unset PYREON_KEYSTORE_PASS

echo "[pyreon] Self-signed release keystore generated (android/release.keystore)."
`,
  )

  // ── README ────────────────────────────────────────────────────────────────
  add(
    'README.md',
    `# ${pascal}

A multiplatform Pyreon app — one \`src/App.tsx\` source rendered on **web**,
**iOS** (SwiftUI), and **Android** (Jetpack Compose).

Every dependency — the web packages AND the native toolchain
(\`@pyreon/native-cli\`, the Swift/Kotlin runtimes and routers) — installs from
npm. The iOS project consumes \`@pyreon/native-runtime-swift\` straight out of
\`node_modules\` as a local SwiftPM package, and the Android project adds the
Kotlin runtime as a Gradle source set, so \`npm install\` is the only fetch
step. Building the native targets additionally needs the platform SDKs on this
machine (Xcode + xcodegen for iOS; the Android SDK + Gradle for Android) — see
<https://pyreon.dev/docs/multiplatform>.

## Web

\`\`\`bash
npm install
npm run dev        # vite dev server
\`\`\`

## iOS (requires Xcode + xcodegen)

\`\`\`bash
npm install        # once per fresh clone
cd ios && xcodegen generate && open ${pascal}.xcodeproj
\`\`\`

\`xcodegen generate\` first runs \`scripts/build-ios.sh\` (\`npm run build:ios\`), which
compiles \`src/\` to \`ios/generated/\` and stages the Pyreon packages' Swift, and every
Xcode build runs it again. XcodeGen fixes the project's FILE list when it generates,
so after adding a \`.tsx\` file or installing or removing a Pyreon package, run
\`xcodegen generate\` again; the Xcode build stops and says so when it is needed.
Xcode runs build phases without your shell's PATH; the scripts look for \`node\` in the
usual places (Homebrew, /usr/local, Volta, nvm, fnm). If yours is elsewhere, put
\`export NODE_BINARY=/absolute/path/to/node\` in \`ios/.xcode.env.local\` (gitignored).

## Android (requires the Android SDK, JDK 17+, and Gradle 9.6+ on PATH)

No Gradle wrapper is generated; use a system \`gradle\` (e.g. \`brew install gradle\`).

\`\`\`bash
npm install             # once per fresh clone
cd android && gradle assembleDebug
\`\`\`

One command, also on a fresh clone and in Android Studio: while Gradle configures the
app module it runs \`pyreon-native wire\`, which resolves the Kotlin sources of every
installed Pyreon package (written to the gitignored \`android/app/pyreon-native.*\`
files), and every build compiles \`src/\` to Kotlin first (\`npm run build:android\`).
Gradle finds \`node\` on its PATH or in the usual places (Homebrew, /usr/local, Volta,
nvm, fnm), and the compile step uses the same one. If yours is elsewhere, set
\`pyreon.node=/absolute/path/to/node\` in \`android/gradle.properties\`.

Edit \`src/App.tsx\` — every target re-compiles from that single file.

## Android release build (signed + R8-minified)

\`\`\`bash
npm run release:android   # generates a self-signed keystore if absent, then assembleRelease
\`\`\`

The keystore is SELF-SIGNED and generated locally (\`android/release.keystore\`
and \`android/keystore.properties\`, both gitignored) — Play App Signing re-signs
store uploads, so this key is enough to install and run the real release
artifact on a device today. When you create a Play Console upload key, point
\`android/keystore.properties\` at it; nothing else changes. To re-run the
app's instrumented tests against the signed, minified release build:
\`cd android && gradle -PpyreonReleaseTests connectedCheck\`. The build already
carries the one extra piece release-mode testing needs:
\`proguard-releasetest-keep.pro\` disables R8 SHRINKING for the TESTED build
only (obfuscation + optimization stay on) — the test frameworks resolve the
Kotlin stdlib, coroutines, tracing and compose test hooks from the app's
classpath, which shrinking strips of everything app code doesn't reach.
Applied only under the property; the shipping config is untouched.

## Crash symbols (readable release stacks)

A release build's crash stack is unreadable on purpose: R8 renames Android
classes and methods, and an iOS release binary reports bare addresses. Both
release lanes keep the file that reverses that, per build:

- \`npm run release:android\` → \`symbols/android/<versionName>-<versionCode>/mapping.txt\`
- \`npm run release:ios\` → \`symbols/ios/<version>-<build>/${pascal}.app.dSYM\` (macOS)

\`symbols/\` is gitignored — archive it with every release you ship. A
\`useCrashReporter()\` report carries the build identity (version, build number,
the R8 mapping id / the dSYM UUID), so the right file is picked for you:

\`\`\`bash
npx pyreon-native symbolicate crash.json --symbols=symbols
\`\`\`

Android uses R8 \`retrace\` from the Android SDK command-line tools (any OS);
iOS uses \`atos\` (macOS with Xcode). Symbols from a different build are refused,
because they would print a plausible but wrong stack.

## Versions (one source for both stores)

\`version.xcconfig\` at the project root is the app's only version number:

- \`MARKETING_VERSION\` is the version users see: Android \`versionName\`, iOS \`CFBundleShortVersionString\`.
- \`CURRENT_PROJECT_VERSION\` is the build number: Android \`versionCode\`, iOS \`CFBundleVersion\`.
  It must be a whole number, and each store upload needs a higher one.

The iOS target uses the file as its base configuration (\`configFiles\` in
\`ios/project.yml\`); \`android/app/build.gradle.kts\` reads the same two keys
and fails the build by name if either is missing or the build number is not a
valid \`versionCode\`. The retained crash symbols are filed under the same
numbers (\`symbols/<platform>/<version>-<build>/\`).

## Adding a platform capability the framework does not ship

The canonical primitives and the built-in hooks cover the common surface. For
anything else — Bluetooth, ARKit, a payments or analytics SDK — \`useNativeModule\`
lowers to a class **you** provide, so you are not blocked on a framework release:

\`\`\`tsx
import { defineNativeModule, useNativeModule } from '@pyreon/primitives'

type Bluetooth = { connect(id: string): Promise<boolean> }

// The WEB implementation. Native targets never run this — the compiler
// replaces the call with your platform class.
defineNativeModule<Bluetooth>('Bluetooth', { connect: async () => false })

function Pairing() {
  const bt = useNativeModule<Bluetooth>('Bluetooth')
  return (
    <Button
      onPress={() => {
        void bt.connect('cuff')
      }}
    >
      Connect
    </Button>
  )
}
\`\`\`

Then drop in the platform halves as ordinary app code:

\`\`\`swift
// ios/Bluetooth.swift — a NO-ARGUMENT initialiser
final class Bluetooth {
  func connect(_ id: String) async -> Bool { true }
}
\`\`\`

\`\`\`kotlin
// android/…/Bluetooth.kt — a SINGLE Context parameter, and declared in the
// package your generated sources use (the --kotlin-package value), since the
// emit references the class unqualified.
class Bluetooth(private val context: Context) {
  suspend fun connect(id: String): Boolean = true
}
\`\`\`

The class name must match the string, and method names/arities must match what
your \`.tsx\` calls — the compiler passes them through verbatim, so \`swiftc\` and
\`kotlinc\` type-check the result in your own build. \`await\` works with no extra
setup.
`,
  )

  // ── AI-agent instructions ─────────────────────────────────────────────────
  // The Pyreon rules and the MCP tool list come from `@pyreon/ai-guidance`,
  // the source `create-zero` and the MCP server's instructions also render, so
  // they cannot drift; only the native-specific sections live here. CLAUDE.md
  // imports AGENTS.md (`@AGENTS.md`) instead of a second copy. Static text:
  // nothing here may name a command the scaffold does not define.
  const pm = opts.packageManager ?? 'npm'
  add('AGENTS.md', agentInstructions(name, pm))
  add('CLAUDE.md', '# CLAUDE.md\n\n@AGENTS.md\n')
  add('.mcp.json', mcpJson(pm, opts.packageManagerVersion))

  return files
}

function agentInstructions(name: string, pm: 'bun' | 'npm' | 'pnpm' | 'yarn'): string {
  const run = (script: string) => `\`${runScript(pm, script)}\``

  return `# ${name}

A Pyreon multi-platform project: **one source (\`src/App.tsx\`) renders on web, iOS (SwiftUI) and Android (Jetpack Compose).** The native targets are compiled from your TypeScript by PMTC — there is no JavaScript engine on the device. It is not React — follow the rules below rather than React habits. Codex, Cursor, Copilot, Gemini, Aider and other agents read this file.

## Commands

- ${run('dev')} — the web build (fast loop, hot reload).
- \`npx pyreon-native check --source=src\` — report every construct the native compiler cannot lower, each as a named warning. Run it after editing shared source.
- ${run('build:ios')} / ${run('build:android')} — compile \`src\` to Swift / Kotlin and build the native project.
- \`npx pyreon-native dev --target=ios\` (or \`android\`) — watch \`src\`, rebuild, reinstall and relaunch on the running simulator/emulator. A rebuild loop, not hot reload.
- ${run('e2e:ios')} / ${run('e2e:android')} — build and launch on the device, then run the Maestro flows in \`.maestro/\`. Give elements a \`data-testid\` and select them with \`id:\`.
- ${run('lint')} — oxlint and the Pyreon lint rules, with the \`readable\` preset. ${run('fix')} formats and applies every autofix (blank lines between declarations, before a return, between component sections).

${renderCoreRules()}

## Native rules

- **Use \`@pyreon/primitives\` in shared source:** \`<Stack>\`, \`<Inline>\`, \`<Layer>\`, \`<Scroll>\`, \`<Text>\`, \`<Heading>\`, \`<Image>\`, \`<Button>\`, \`<Press>\`, \`<Field>\`, \`<Toggle>\`, \`<Modal>\`, \`<Link>\`, … One event name per concept: \`onPress\` (not \`onClick\`).
- **The native compiler accepts a narrow, declarative subset.** Anything outside it produces a _named warning_ from \`pyreon-native check\` and does not run on the device. Fix warnings by name; do not silence them.
- **Device features come from hooks the compiler recognizes** (for example \`useStorage\`, \`useFetch\`, \`useGeolocation\`, \`usePush\`, \`useAuth\`). For anything else, \`useNativeModule('Name')\` calls a Swift/Kotlin class you write in \`ios/\` and \`android/\` — see README.md.
- **Native routing** is an explicit \`createRouter({ routes: [...] })\` array (no file-based routing on native).

${renderToolsSection()}

## Docs

- Multi-platform status and the device-proven capability matrix: https://pyreon.dev/docs/multiplatform
- Which libraries run on native: https://pyreon.dev/docs/multiplatform-libraries
`
}
