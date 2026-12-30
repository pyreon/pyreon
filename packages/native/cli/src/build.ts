// Core build orchestration — turn a directory of Pyreon TSX into a
// directory of native (Swift / Kotlin) source files.
//
// Phase 0 scope (per roadmap PR 2):
//   - Walk a source directory for `*.tsx` files (skip nested directories
//     and `*.test.tsx` for now — Phase 1 expands)
//   - For each input file, call `@pyreon/native-compiler` `transform()`
//     with the requested target
//   - Write output to a mirrored path in the out directory, with the
//     target-appropriate extension (.swift / .kt)
//   - Prepend a provenance comment naming the Pyreon source file
//
// What's NOT here (deferred):
//   - File watching / hot reload — Phase 3
//   - Incremental compilation — Phase 1+
//   - Per-component output splitting beyond 1-file-in-1-file-out
//   - Cross-file symbol resolution

import { duplicateTypeWarnings } from './duplicate-types'
import { existsSync, readdirSync, readFileSync, realpathSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type { NativeCompiler, TargetLanguage } from '@pyreon/native-compiler'
import { createModuleIndex, transform } from '@pyreon/native-compiler'
import { duplicateBindingWarnings } from './duplicate-bindings'
import { nearestPackageDir } from './native-sources'

export interface BuildOptions {
  /** Configured compiler shared with check/editor diagnostics. */
  compiler?: Pick<NativeCompiler, 'transform'> | undefined
  /** Directory containing `.tsx` sources to compile. */
  source: string
  /** Directory where emitted native code is written. */
  out: string
  /** Which native language to emit. */
  target: TargetLanguage
  /**
   * Kotlin package name prepended to each emitted `.kt` file's first
   * line. Ignored for the Swift target. Required when the emitted code
   * is consumed from a Kotlin host that imports it by fully-qualified
   * name (e.g. an Android Compose `MainActivity` doing
   * `import com.pyreon.generated.TodoApp`). Without this option the
   * emit lives in Kotlin's anonymous root package, which is fine for
   * single-file `kotlinc` validation but doesn't work in real Android
   * apps where the JVM module loader needs FQNs.
   */
  kotlinPackage?: string
  /** Canonical font name → iOS PostScript name (Swift Font.custom). */
  fonts?: Record<string, string>
}

export interface BuildResult {
  /** Number of `.tsx` files successfully compiled. */
  filesCompiled: number
  /** Aggregated warnings across all transform invocations. */
  warnings: { file: string; warning: string }[]
  /** Per-file outputs — useful for tests + consumer scripts. */
  outputs: { source: string; output: string; code: string }[]
  /**
   * Web-only entry files skipped by the native build (they import a
   * web-only runtime — see `isWebOnlyEntry`). Surfaced (not silently
   * dropped) so the CLI can report what it skipped — a web entry left in
   * a `--source` tree is a normal, expected shape, but a SHARED file
   * accidentally importing the DOM runtime should be visible.
   */
  skippedWebEntries: string[]
}

/**
 * A `.tsx` that imports a web-only runtime — `@pyreon/runtime-dom` (the
 * client `mount`/`hydrateRoot` DOM renderer) or `@pyreon/runtime-server`
 * (SSR `renderToString`) — is a WEB ENTRY POINT, not a shared component
 * source. It calls platform-only APIs (`document.getElementById`,
 * `mount(App, root)`) that have no native equivalent, so PMTC must skip
 * it: compiling it emits `document.getElementById(...)` into Swift /
 * Kotlin, which can't compile. The scaffold's `entry-web.tsx` is the
 * canonical case; detecting by IMPORT (not filename) also covers
 * `main.tsx` / `entry-client.tsx` / any user-named web entry, and never
 * false-skips a shared component (a shared file importing the DOM
 * runtime is itself a bug this surfaces).
 */
const WEB_ONLY_IMPORT_RE = /\bfrom\s+['"]@pyreon\/(?:runtime-dom|runtime-server)['"]/

export function isWebOnlyEntry(code: string): boolean {
  return WEB_ONLY_IMPORT_RE.test(code)
}

/** Folders whose scripts are no part of the app: packages, tests and stories, and what starts with a dot. */
const NOT_THE_APP = /^(?:\..+|node_modules|__\w+__|tests?|testing|test-\w+|specs?|e2e|cypress|playwright|stories|fixtures|mocks)$/

/** Folders of a package, beside its source, that hold what a build writes, a platform's project or the team's scripts. */
const BESIDE_THE_APP = /^(?:dist|build|out|lib|coverage|public|ios|android|scripts|tools|bin)$/

/** `bus.test.ts`, `Row.stories.tsx`, `vite.config.ts`, `test-setup.ts` */
const NOT_APP_SCRIPT = /(?:^|[.-])(?:d|tests?|spec|stories|story|mocks?|bench|config|vitest|jest|setupTests)(?:[.-][\w.-]*)?\.[cm]?[jt]sx?$/

const isScript = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path) && !NOT_APP_SCRIPT.test(basename(path))

/**
 * The app's scripts that are not in `compiled`: its web entries (`entry-web.tsx`, `main.ts`), and `.ts` files. No native
 * file comes out of them, but the compiler reads them for what they give the rest of the app, such as a handler that
 * sends the user to the login page (`ModuleIndexOptions.otherModules`). They are those of the app's package, which can
 * have its entry beside the source tree or in another folder. An entry in another package is not found: the compiler
 * then warns of the handler that nothing sets.
 */
export function findOtherScripts(sourceDir: string, compiled: readonly string[]): string[] {
  const source = resolve(sourceDir)
  const appDir = nearestPackageDir(source) ?? source
  const isApp = (dir: string): boolean => {
    const name = basename(dir)
    if (NOT_THE_APP.test(name) || existsSync(join(dir, 'package.json'))) return false

    return !(BESIDE_THE_APP.test(name) && dirname(dir) === appDir) || source === dir || source.startsWith(dir + sep)
  }
  const known = new Set(compiled)

  return findFiles(appDir, isScript, isApp).filter((path) => !known.has(path))
}

/** Map a TSX source path to the target's expected file extension. */
function outputExtension(target: TargetLanguage): string {
  return target === 'swift' ? '.swift' : '.kt'
}

/**
 * Provenance comment prepended to each emitted file: the Pyreon source it
 * came from, for a reader of the generated code. A COMMENT on both targets,
 * deliberately not Swift's `#sourceLocation(file:line:)`.
 *
 * The emit has no per-statement line map, so a `#sourceLocation(file:
 * "App.tsx", line: 1)` header told the compiler that generated line N was
 * `App.tsx` line N — true of no line. Every compile error, debugger frame
 * and symbolicated crash (`atos` over the dSYM) then named the .tsx at a
 * line holding something else entirely (a comment, an import). The
 * generated Swift's own file and line are at least correct and on disk.
 */
function sourceMapHeader(originalPath: string): string {
  return `// pyreon-source: ${originalPath}\n`
}

/**
 * Import preamble prepended to each emitted file. PMTC emits SwiftUI /
 * Compose vocabulary (`View`, `@State`, `VStack`, `@Composable`,
 * `mutableStateOf`, `Column`, `Arrangement`, etc.) — those symbols need
 * a `import SwiftUI` / `import androidx.compose.*` line at the top of
 * every generated file or the compiler can't resolve them.
 *
 * Pyreon-runtime imports (`PyreonRuntime`, `PyreonRouter` on Swift;
 * `com.pyreon.runtime.*`, `com.pyreon.router.*` on Kotlin) are also
 * included because most emitted files reference at least one of:
 * `@PyreonAppStorage`, `rememberPyreonStorage`, `PyreonRouter`, the
 * canonical-primitive impls. Unused imports are harmless on both
 * targets — Swift's `-warnings-as-errors` for unused-imports is opt-in,
 * and Kotlin's `-Werror` flag isn't enabled by the standard project
 * templates.
 *
 * Kotlin gets wildcard imports for breadth; specific deep imports
 * (KeyboardOptions, ImeAction, etc.) come from the same package roots
 * already named.
 */
/**
 * Imports needed only by SOME emitted shapes, keyed on the emitted
 * code's content. Kept OUT of the unconditional header because they
 * pull artifacts not every host declares: `kotlinx.serialization.json`
 * needs the -json artifact (the unconditional `Serializable` import
 * only needs -core), and while Compose pulls kotlinx-coroutines
 * transitively, hosts that never fetch shouldn't carry the imports.
 *
 * Device-found (fetch-arc): the kotlinc validate loop concatenates the
 * STUBS into the same file — no imports needed — so the missing
 * `withContext` / `Dispatchers` / `Json` imports only surfaced on the
 * first REAL `gradle assembleDebug` of a useFetch screen.
 */
/**
 * Compose's enter/exit transition builders: `fadeIn`, `scaleOut`, `slideInHorizontally`, `expandVertically`, … — all
 * in `androidx.compose.animation`, none covered by a star import. Followed by `(` OR `{`: the trailing-lambda form
 * (`slideInVertically { it }`) is the `.clickable` trap the predicates above already document.
 */
const COMPOSE_TRANSITION_BUILDER =
  /(?<![.\w])(?:(?:fade|scale|slide|expand|shrink)(?:In|Out)(?:Horizontally|Vertically)?|(?:expand|shrink)(?:Horizontally|Vertically))(?=\s*[({])/g

export function conditionalKotlinImports(emitted: string): string {
  const imports: string[] = []
  // `delay` is emitted by the useInterval / useTimeout lowering. Unqualified
  // (the stub file is a single default-package unit and cannot declare
  // `package kotlinx.coroutines`), so the real build needs the import.
  if (/\bdelay\(/.test(emitted)) imports.push('import kotlinx.coroutines.delay')
  // useHotkey. Three separate packages, none covered by the unconditional star
  // imports (Kotlin star imports are single-package, and only
  // androidx.compose.foundation.{layout,lazy,text}.* are unconditional — not
  // `foundation` itself). Verified against the real androidx artifacts:
  // `androidx.compose.ui.input.key.*` alone covers Key, KeyEventType, both
  // Modifier extensions AND the KeyEvent extension PROPERTIES, which are
  // extensions rather than members and so need the import to resolve.
  //
  // Matched on `[({]` because the emit uses the TRAILING-LAMBDA form
  // `.onPreviewKeyEvent { … }`. A predicate keyed on `.onPreviewKeyEvent(`
  // would miss every real emit — the documented `.clickable` trap, which cost
  // a device build once already.
  if (/\.onPreviewKeyEvent\s*[({]/.test(emitted)) {
    imports.push('import androidx.compose.ui.input.key.*')
  }
  if (/\.focusRequester\s*[({]/.test(emitted) || emitted.includes('FocusRequester(')) {
    imports.push('import androidx.compose.ui.focus.FocusRequester')
    imports.push('import androidx.compose.ui.focus.focusRequester')
  }
  if (/\.focusable\s*[({]/.test(emitted)) {
    imports.push('import androidx.compose.foundation.focusable')
  }
  // useStorage lowers to `rememberSaveable { … }`, which lives in
  // androidx.compose.runtime.SAVEABLE — a sub-package the unconditional
  // `androidx.compose.runtime.*` star import does not reach (Kotlin star
  // imports are single-package).
  //
  // So `useStorage` had never built in a real Android app. The kotlinc stub
  // declares rememberSaveable, so every validate-loop check resolved it, and no
  // gated example used the hook until now — the device gate is the only thing
  // that could have caught it, and it did, with
  // `Unresolved reference 'rememberSaveable'`.
  //
  // `[({]` because the emit is the TRAILING-LAMBDA form. Keyed on
  // `rememberSaveable(` alone this would match nothing real — the same
  // `.clickable` trap the comment above already records.
  if (/\brememberSaveable\s*[({]/.test(emitted)) {
    imports.push('import androidx.compose.runtime.saveable.rememberSaveable')
  }
  if (emitted.includes('withContext(')) imports.push('import kotlinx.coroutines.withContext')
  if (emitted.includes('Dispatchers.')) imports.push('import kotlinx.coroutines.Dispatchers')
  // M4.5: an `async () => { await … }` event handler emits
  // `pyreonAsyncScope.launch { … }` (the coroutine scope hoisted from
  // `rememberCoroutineScope()`, which IS covered by the star-imported
  // androidx.compose.runtime.*). `launch` is a kotlinx.coroutines extension on
  // CoroutineScope, outside any star-import — same class as withContext.
  if (emitted.includes('.launch {')) imports.push('import kotlinx.coroutines.launch')
  if (emitted.includes('Json.')) imports.push('import kotlinx.serialization.json.Json')
  // An enum entry 0.55 stored under a mangled name still reads it (`@JsonNames`, emitKotlinEnum): -json artifact, opt-in.
  if (emitted.includes('@JsonNames(')) {
    imports.push('import kotlinx.serialization.ExperimentalSerializationApi', 'import kotlinx.serialization.json.JsonNames')
  }
  // `Json.encodeToString(x)` is a reified EXTENSION on StringFormat — it needs
  // its own import on the real device build (the kotlinc stub fakes it as a
  // Json member, so the validate gate passes WITHOUT this, the classic
  // stub-masks-a-missing-import trap). `.encodeToString(` also covers a bare
  // `x.encodeToString()` if the emit ever produces one.
  if (emitted.includes('.encodeToString(')) {
    imports.push('import kotlinx.serialization.encodeToString')
  }
  // Bundled-image emit (asset-pipeline arc): the Image composable +
  // painterResource + ContentScale live outside the unconditional
  // star-import set (Kotlin star imports are single-package).
  if (emitted.includes('painterResource(')) {
    imports.push('import androidx.compose.foundation.Image')
    imports.push('import androidx.compose.ui.res.painterResource')
  }
  if (emitted.includes('ContentScale.')) {
    imports.push('import androidx.compose.ui.layout.ContentScale')
  }
  // `<Text truncate>` emits `overflow = TextOverflow.Ellipsis`. Same
  // single-package star-import trap: TextOverflow lives in
  // androidx.compose.ui.text.style, which `androidx.compose.ui.*` does NOT
  // reach. The validate loop concatenates its stubs into one unit and so
  // resolves it either way — only the real gradle build needs this line.
  if (emitted.includes('TextOverflow.')) {
    imports.push('import androidx.compose.ui.text.style.TextOverflow')
  }
  // Color / RoundedCornerShape (PR-1.3 device-found): the emit produces
  // `Color(0xFF…)` (any `color=` prop, e.g. an Icon tint) and
  // `RoundedCornerShape(…)` (a `radius` prop), but neither lives in a
  // star-imported package. The kotlinc validate loop MASKED this — its
  // stubs provide both — so only a REAL Android build surfaced the
  // unresolved reference (same stub-masked class as the fetch imports +
  // the phantom pyreonIcon). The icons showcase's `color="primary"`
  // header was the first real-build Color() in any example.
  // M3.4 image picker: the emit wires a composable-scope ActivityResult
  // launcher (`picker.launcher = rememberLauncherForActivityResult(
  // ActivityResultContracts.PickVisualMedia()) { … }`). BOTH symbols live in
  // androidx.activity (`.compose` / `.result.contract`) — outside every
  // star-imported package, and the kotlinc validate loop's stubs would resolve
  // them regardless, so ONLY a real gradle build surfaces a missing import.
  // Added proactively per the M2.5 lesson (check the trap while probing rather
  // than waiting for the device gate to go red).
  if (emitted.includes('rememberLauncherForActivityResult(')) {
    imports.push('import androidx.activity.compose.rememberLauncherForActivityResult')
  }
  if (emitted.includes('ActivityResultContracts.')) {
    imports.push('import androidx.activity.result.contract.ActivityResultContracts')
  }
  if (emitted.includes('Color(')) {
    imports.push('import androidx.compose.ui.graphics.Color')
  }
  if (emitted.includes('RoundedCornerShape(')) {
    imports.push('import androidx.compose.foundation.shape.RoundedCornerShape')
  }
  // `.background(...)` — the canonical `background=` prop AND the inline-`style`
  // connector's backgroundColor both emit it. `Modifier.background` lives in the
  // ROOT androidx.compose.foundation package, NOT the star-imported
  // .layout/.lazy/.text sub-packages — the same stub-masked latent-missing class
  // as `.clickable`/`verticalScroll` (the validate-kotlin loop concatenates
  // stubs, so it resolved the symbol regardless of import and could not catch
  // the missing one). No prior Android example exercised a `background` on a real
  // `gradle assembleDebug`; added here alongside the inline-style connector.
  if (emitted.includes('.background(')) {
    imports.push('import androidx.compose.foundation.background')
  }
  // <Transition duration/easing> — the configured emit's explicit fade
  // specs. fadeIn/fadeOut live in androidx.compose.animation; tween + the
  // easing constants in androidx.compose.animation.core. Sub-package
  // symbols the star imports don't cover — the exact stub-masked-symbol
  // class (the validate loop's stubs resolve them regardless of import;
  // only the real gradle build catches the miss, and it did).
  //
  // Every enter/exit transition a preset can emit is imported by its own call,
  // not just the fade: `slide-*` and `scale-in` lowered to slideIn/Out… and
  // scaleIn/Out with NO import, so any slide or scale <Transition> failed the
  // real Android build with "Unresolved reference 'slideInHorizontally'" while
  // the stub-concatenating validate loop passed it. Found by the router demo's
  // presets page, the first Android build to render one.
  // Keyed on the builder NAME SHAPE rather than a list, so a builder no emit
  // uses yet (expandVertically, shrinkHorizontally, …) resolves too.
  for (const fn of new Set(emitted.match(COMPOSE_TRANSITION_BUILDER) ?? [])) {
    imports.push(`import androidx.compose.animation.${fn}`)
  }
  if (/\btween\(/.test(emitted)) {
    imports.push('import androidx.compose.animation.core.tween')
  }
  // <Transition easing="spring">: `spring(dampingRatio =, stiffness =)` is the
  // same sub-package as tween.
  if (/\bspring\(dampingRatio = /.test(emitted)) {
    imports.push('import androidx.compose.animation.core.spring')
  }
  for (const easing of ['LinearEasing', 'FastOutSlowInEasing', 'FastOutLinearInEasing', 'LinearOutSlowInEasing']) {
    if (emitted.includes(easing)) {
      imports.push(`import androidx.compose.animation.core.${easing}`)
    }
  }
  // `.clip(RoundedCornerShape(...))` — canonical `radius=` AND inline
  // `borderRadius`. The `clip` Modifier extension is androidx.compose.ui.draw,
  // NOT the single-package star `androidx.compose.ui.*`. RoundedCornerShape
  // already had its own arm (above); `.clip` itself was latent-missing.
  if (emitted.includes('.clip(')) {
    imports.push('import androidx.compose.ui.draw.clip')
  }
  // `.alpha(...)` — inline-`style` opacity (and KeepAlive visibility-preservation).
  // The `alpha` Modifier extension is androidx.compose.ui.draw, likewise not the
  // star ui.*.
  if (emitted.includes('.alpha(')) {
    imports.push('import androidx.compose.ui.draw.alpha')
  }
  // The transform props (`scale` / `rotate` on any primitive) — Modifier
  // extensions in androidx.compose.ui.draw like `alpha`. Keyed on the CALL so
  // `scaleIn(` / a `.scale` property read never pulls them. (`offset` is in the
  // star-imported foundation.layout.)
  if (/\.scale\(/.test(emitted)) {
    imports.push('import androidx.compose.ui.draw.scale')
  }
  if (/\.rotate\(/.test(emitted)) {
    imports.push('import androidx.compose.ui.draw.rotate')
  }
  // `.border(BorderStroke(...))` — inline-`style` borderWidth/borderColor. Both
  // the `border` Modifier extension AND `BorderStroke` live in the ROOT
  // androidx.compose.foundation package (NOT the star-imported sub-packages),
  // same class as `.background`.
  if (emitted.includes('.border(')) {
    imports.push('import androidx.compose.foundation.border')
  }
  if (emitted.includes('BorderStroke(')) {
    imports.push('import androidx.compose.foundation.BorderStroke')
  }
  // <Field kind="password"> / dynamic kind: PasswordVisualTransformation +
  // VisualTransformation.None both live in androidx.compose.ui.text.input — the
  // unconditional set only imports `ImeAction` from that package (Kotlin star
  // imports are single-package). Same stub-masked class as Color /
  // RoundedCornerShape: the kotlinc validate stub provides both, so a REAL
  // gradle build was the only thing that would surface the missing import —
  // and no example had used `kind="password"` yet, so the STATIC-password path
  // shipped with a latent unresolved-reference bug this closes alongside the
  // dynamic-kind lowering.
  if (emitted.includes('PasswordVisualTransformation(')) {
    imports.push('import androidx.compose.ui.text.input.PasswordVisualTransformation')
  }
  // <Field kind="number"|"email"|"tel"|"url"|"search"> emits
  // `KeyboardOptions(keyboardType = KeyboardType.Uri)`. KeyboardType lives in
  // androidx.compose.ui.text.input beside ImeAction, but the unconditional
  // header imports only `ImeAction` from it (#3843: a real Compose compile
  // failed with `Unresolved reference 'KeyboardType'`; no example used a
  // non-text Field kind, and the kotlinc stub gate resolves it regardless).
  // Guarded across every kind by tests/kotlin-symbol-resolution.test.ts.
  if (/\bKeyboardType\./.test(emitted)) {
    imports.push('import androidx.compose.ui.text.input.KeyboardType')
  }
  if (emitted.includes('VisualTransformation.')) {
    imports.push('import androidx.compose.ui.text.input.VisualTransformation')
  }
  // A11y emit (<… accessibilityLabel>): the `.semantics { contentDescription
  // = … }` modifier + the `contentDescription` semantics property both live in
  // androidx.compose.ui.semantics — a sub-package NOT covered by the
  // star-imported androidx.compose.ui.* (Kotlin star imports are
  // single-package). Same stub-masked class as Color / RoundedCornerShape:
  // the kotlinc validate loop's stub provides them, so only a REAL Android
  // build would surface a missing import — these conditional imports keep the
  // real gradle build resolvable.
  if (emitted.includes('.semantics {')) {
    imports.push('import androidx.compose.ui.semantics.semantics')
  }
  // `contentDescription` (accessibilityLabel) — gated precisely so a role-only
  // `.semantics { role = … }` emit doesn't pull an unused import.
  if (emitted.includes('contentDescription =')) {
    imports.push('import androidx.compose.ui.semantics.contentDescription')
  }
  // A11y emit (<… accessibilityRole>): button/image emit `role = Role.X` (needs
  // both the `role` extension property + the `Role` class), header emits
  // `heading()` — all in the androidx.compose.ui.semantics sub-package, same
  // stub-masked-on-validate / needs-real-import-on-gradle shape as the above.
  if (emitted.includes('Role.')) {
    imports.push('import androidx.compose.ui.semantics.Role')
    imports.push('import androidx.compose.ui.semantics.role')
  }
  if (emitted.includes('heading()')) {
    imports.push('import androidx.compose.ui.semantics.heading')
  }
  // A11y emit (<… accessibilityHidden>): clearAndSetSemantics also lives in the
  // androidx.compose.ui.semantics sub-package (single-package star import
  // doesn't cover it). Same stub-masked class — the conditional import keeps
  // the real gradle build resolvable.
  if (emitted.includes('.clearAndSetSemantics {')) {
    imports.push('import androidx.compose.ui.semantics.clearAndSetSemantics')
  }
  // Scroll emit (<Scroll>): verticalScroll/horizontalScroll/
  // rememberScrollState live in the ROOT androidx.compose.foundation
  // package — NOT covered by the star-imported foundation.layout/.lazy/
  // .text sub-packages. Stub-masked like Color; latent until an example
  // first <Scroll>s on a real Android build.
  if (emitted.includes('verticalScroll(') || emitted.includes('horizontalScroll(')) {
    imports.push('import androidx.compose.foundation.rememberScrollState')
  }
  if (emitted.includes('verticalScroll(')) {
    imports.push('import androidx.compose.foundation.verticalScroll')
  }
  if (emitted.includes('horizontalScroll(')) {
    imports.push('import androidx.compose.foundation.horizontalScroll')
  }
  // useColorScheme emit (`if (isSystemInDarkTheme()) "dark" else "light"`):
  // isSystemInDarkTheme is a top-level @Composable in the ROOT
  // androidx.compose.foundation package — NOT covered by the star-imported
  // .layout/.lazy/.text sub-packages. Same stub-masked class as
  // verticalScroll/clickable: the validate-kotlin loop concatenates stubs, so
  // it resolves the symbol regardless of import and CANNOT catch a missing
  // one — latent until the counter (M2.5) became the first Android example to
  // read useColorScheme on a real `gradle assembleDebug` (the device gate).
  if (emitted.includes('isSystemInDarkTheme(')) {
    imports.push('import androidx.compose.foundation.isSystemInDarkTheme')
  }
  // <Transition show> emit (`AnimatedVisibility(visible = …) { … }`):
  // AnimatedVisibility lives in androidx.compose.animation — NOT covered by any
  // star-imported package (runtime / foundation.layout|lazy|text / material /
  // ui). Same stub-masked class as isSystemInDarkTheme: the validate-kotlin
  // loop concatenates stubs, so it resolves the symbol regardless of import and
  // CANNOT catch a missing one — added PROACTIVELY here (caught while probing
  // the emit for the M2.7 animations device-assertion, before any real
  // `gradle assembleDebug` failed on it — the counter is the first Android
  // example to render a <Transition>).
  if (emitted.includes('AnimatedVisibility(')) {
    imports.push('import androidx.compose.animation.AnimatedVisibility')
  }
  // <TransitionGroup> emit (`Column(modifier = Modifier.animateContentSize())`):
  // animateContentSize is a Modifier extension in androidx.compose.animation --
  // NOT star-imported, exactly like AnimatedVisibility. Added PROACTIVELY (the
  // M2.8 animated-list device-assertion is the first Android example to render
  // a <TransitionGroup>; caught while probing the emit, before any real
  // `gradle assembleDebug` failed on the unresolved reference).
  if (emitted.includes('animateContentSize(')) {
    imports.push('import androidx.compose.animation.animateContentSize')
  }
  // <Press> clickable modifiers live in the ROOT androidx.compose.foundation
  // package (NOT the star-imported .layout/.lazy/.text sub-packages), same
  // stub-masked class as verticalScroll. NO Android example had used <Press>
  // on a real gradle build before the M2.3 gesture arc, so `.clickable`
  // itself was a latent missing import — added here alongside the new
  // `.combinedClickable` (onPress + onLongPress). combinedClickable is
  // stable since Compose 1.6 (no @OptIn); if a device build proves an older
  // BOM needs the opt-in, that's the follow-up the Android CI catches.
  // Match BOTH call shapes. `<Press>` emits the paren form `.clickable(...)`,
  // but `<Link>` emits a TRAILING LAMBDA — `Modifier.clickable { navigate() }` —
  // and a predicate keyed on `.clickable(` misses it entirely. That is how the
  // first `<Link>` in an Android example broke `gradle assembleDebug` with
  // "Unresolved reference 'clickable'" while every pre-merge gate stayed green:
  // the validate-kotlin loop CONCATENATES stubs, so it resolves the symbol with
  // or without the import and structurally cannot catch a missing one.
  //
  // General shape: these predicates test emitted SYNTAX, so any Kotlin call
  // that can appear as both `foo(...)` and `foo { ... }` needs both forms.
  if (/\.clickable\s*[({]/.test(emitted)) {
    imports.push('import androidx.compose.foundation.clickable')
  }
  if (emitted.includes('.combinedClickable(')) {
    imports.push('import androidx.compose.foundation.combinedClickable')
  }
  // <Press onSwipeLeft/onSwipeRight> → `.pointerInput { detectHorizontalDragGestures }`.
  // Both live in sub-packages the star imports don't cover
  // (androidx.compose.ui.input.pointer / androidx.compose.foundation.gestures)
  // — the exact stub-masked-symbol class: the validate loop resolves them
  // from the concatenated stubs with or without the import.
  if (emitted.includes('.pointerInput(')) {
    imports.push('import androidx.compose.ui.input.pointer.pointerInput')
  }
  if (emitted.includes('LocalDensity.current')) {
    imports.push('import androidx.compose.ui.platform.LocalDensity')
  }
  // Every `detect*Gestures` detector (chart-host tap-select, `<Press
  // onSwipeLeft/onSwipeRight>` drag, `<PlotChart dataZoom>` pinch/pan) lives
  // in the same package, so DERIVE the import from whatever the emit
  // actually contains rather than keeping an arm per symbol. The enumerated
  // form had an arm for the horizontal drag and none for `detectTapGestures`
  // / `detectTransformGestures`, and the gap is invisible to the kotlinc stub
  // gate — that gate concatenates the stubs into one compilation unit, so a
  // symbol resolves there with or without an import. Only the real `gradle
  // assembleDebug` sees it, one CI round later.
  for (const m of new Set(emitted.match(/\bdetect[A-Za-z]+Gestures\b/g) ?? [])) {
    imports.push(`import androidx.compose.foundation.gestures.${m}`)
  }
  // `<PlotChart navigator>` / `<PlotChart brush>` (`@pyreon/charts` native-plugin `hosts.ts`): the drag
  // surfaces are written as `awaitEachGesture { awaitFirstDown(); drag(id) {…} }`
  // so the hit is classified from the DOWN point (detectDragGestures reports the
  // slop-crossing point instead). The three live in foundation.gestures, the
  // per-event delta extension in ui.input.pointer — none star-imported.
  for (const m of ['awaitEachGesture', 'awaitFirstDown', 'drag'] as const) {
    // `awaitEachGesture {` takes a TRAILING LAMBDA — match both call shapes.
    if (new RegExp(`\\b${m}\\s*[({]`).test(emitted)) imports.push(`import androidx.compose.foundation.gestures.${m}`)
  }
  if (emitted.includes('.positionChange()')) {
    imports.push('import androidx.compose.ui.input.pointer.positionChange')
  }
  // M3.1 haptics (`const h = useHaptics()`): the Compose haptic surface
  // `LocalHapticFeedback` lives in androidx.compose.ui.platform — NOT
  // covered by the star-imported androidx.compose.ui.* (single-package).
  // No gated Android app used haptics before, so this is a first-use
  // import (the same latent-missing class as `.clickable` in M2.3);
  // keyed on the emitted `LocalHapticFeedback.current` read.
  if (emitted.includes('LocalHapticFeedback.current')) {
    imports.push('import androidx.compose.ui.platform.LocalHapticFeedback')
  }
  // M3.2 share (`const share = useShare()`): the emitted code reads
  // `LocalContext.current` to inject the Context into PyreonShare. Lives
  // in androidx.compose.ui.platform (not the star-imported ui.*). No
  // gated Android app used LocalContext before (clipboard's was a latent-
  // missing import — no gated app exercised it), so add it here keyed on
  // the emitted read. (The Intent / createChooser / ACTION_SEND symbols
  // live inside PyreonShare.kt's own imports, not the emitted app code.)
  if (emitted.includes('LocalContext.current')) {
    imports.push('import androidx.compose.ui.platform.LocalContext')
  }
  // M2.2 size-class (`const sizeClass = useSizeClass()`): the emitted code
  // reads `LocalConfiguration.current.screenWidthDp`. LocalConfiguration
  // lives in androidx.compose.ui.platform (same single-package as
  // LocalContext, NOT the star-imported ui.*), so it needs its own
  // conditional import keyed on the emitted read.
  if (emitted.includes('LocalConfiguration.current')) {
    imports.push('import androidx.compose.ui.platform.LocalConfiguration')
  }
  // `<ColorModeProvider mode="dark">` provides a copy of the configuration
  // with its night bit set — android.content.res.Configuration, which no
  // star import covers.
  if (emitted.includes('Configuration.UI_MODE_NIGHT')) {
    imports.push('import android.content.res.Configuration')
  }
  // Text typography (rocketstyle/styled/inline-style on a Text → fontSize/
  // fontWeight/fontStyle/textAlign args). Each type lives in its own sub-package
  // (NOT star-imported ui.*), keyed on the emitted symbol.
  if (emitted.includes('.sp')) {
    imports.push('import androidx.compose.ui.unit.sp')
  }
  if (emitted.includes('FontWeight.')) {
    imports.push('import androidx.compose.ui.text.font.FontWeight')
  }
  if (emitted.includes('FontStyle.')) {
    imports.push('import androidx.compose.ui.text.font.FontStyle')
  }
  if (emitted.includes('TextAlign.')) {
    imports.push('import androidx.compose.ui.text.style.TextAlign')
  }
  // A `<Text>` inside a text: the string is built from styled runs.
  if (emitted.includes('buildAnnotatedString {')) {
    imports.push('import androidx.compose.ui.text.buildAnnotatedString')
  }
  if (emitted.includes('SpanStyle(')) {
    imports.push('import androidx.compose.ui.text.SpanStyle')
  }
  // Modal emit (<Modal>): Dialog is androidx.compose.ui.window — not in
  // the star-imported ui.* (single-package).
  if (emitted.includes('Dialog(')) {
    imports.push('import androidx.compose.ui.window.Dialog')
  }
  // Remote image (<Image src="http…">): AsyncImage is Coil 3's
  // composable — needs the import AND the io.coil-kt.coil3:coil-compose +
  // coil-network-okhttp deps (wired into the host + scaffold gradle; Coil 3
  // loads nothing over http without a network artifact).
  if (emitted.includes('AsyncImage(')) {
    imports.push('import coil3.compose.AsyncImage')
  }
  // Icon emit (PR-1.3): compile-time Icons.Filled references need the
  // Icons object + one import per used glyph (Kotlin star imports are
  // single-package; the filled glyphs each live as a top-level val).
  const glyphs = [...new Set([...emitted.matchAll(/Icons\.Filled\.(\w+)/g)].map((m) => m[1]!))]
  if (glyphs.length > 0) {
    imports.push('import androidx.compose.material.icons.Icons')
    for (const g of glyphs.sort()) {
      imports.push(`import androidx.compose.material.icons.filled.${g}`)
    }
  }

  return imports.length === 0 ? '' : imports.join('\n') + '\n'
}

export function importHeader(target: TargetLanguage): string {
  if (target === 'swift') {
    return [
      'import SwiftUI',
      'import Foundation', // String(format:) for toFixed, NumberFormatter, etc.
      'import PyreonRuntime',
      'import PyreonRouter',
      '',
    ].join('\n')
  }

  return [
    'import androidx.compose.runtime.*',
    'import androidx.compose.foundation.layout.*',
    'import androidx.compose.foundation.lazy.*',
    'import androidx.compose.foundation.text.*',
    'import androidx.compose.material.*',
    'import androidx.compose.ui.*',
    'import androidx.compose.ui.Modifier',
    'import androidx.compose.ui.Alignment',
    'import androidx.compose.ui.platform.testTag',
    'import androidx.compose.ui.unit.*',
    'import androidx.compose.ui.text.input.ImeAction',
    'import kotlinx.serialization.Serializable',
    'import kotlinx.serialization.SerialName',
    'import com.pyreon.runtime.*',
    'import com.pyreon.router.*',
    '',
  ].join('\n')
}

/** Every `.tsx` file of a directory and of the folders in it, without tests and stories. */
export const findTsxFiles = (sourceDir: string): string[] => findFiles(sourceDir, (path) => path.endsWith('.tsx') && !/\.(?:test|spec|stories|story|bench)\.tsx$/.test(path))

function findFiles(sourceDir: string, isWanted: (path: string) => boolean, isEntered = (dir: string): boolean => basename(dir) !== 'node_modules'): string[] {
  const found: string[] = []
  // A link can lead back to a folder around it.
  const entered = new Set<string>()
  function walk(dir: string): void {
    const at = realpathSync(dir)
    if (entered.has(at)) return
    entered.add(at)
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      const stat = statSync(path, { throwIfNoEntry: false })
      if (stat?.isDirectory() === true) {
        if (isEntered(path)) walk(path)
      } else if (stat?.isFile() === true && isWanted(path)) {
        found.push(path)
      }
    }
  }
  walk(sourceDir)

  return found.sort()
}

/**
 * Run the build over a source tree. Returns the result; throws only on
 * unrecoverable IO errors (missing source dir, write failure). Compiler
 * warnings are collected into `result.warnings`; transform errors on a
 * single file abort the whole build (matches the canonical compiler-CLI
 * contract — partial-success builds are misleading).
 */
/**
 * The Kotlin packages the shipped runtime sources declare. Generated code must live OUTSIDE them: Kotlin resolves a
 * name to a declaration of the file's own package before a default import, so a generated `data class Error` (or
 * `Pair`, `Result`, `Color`…) in `com.pyreon.runtime` would shadow `kotlin.Error` in every runtime file that spells it
 * bare — the Swift name-shadowing class, which a separate package rules out on Kotlin (#4765). Locked against the
 * runtime sources by `tests/kotlin-runtime-packages.test.ts`.
 */
export const RUNTIME_KOTLIN_PACKAGES: readonly string[] = ['com.pyreon.router', 'com.pyreon.runtime']

export function build(options: BuildOptions): BuildResult {
  if (options.target === 'kotlin' && options.kotlinPackage && RUNTIME_KOTLIN_PACKAGES.includes(options.kotlinPackage)) {
    throw new Error(
      `[Pyreon] --kotlin-package=${options.kotlinPackage} is a package of the Pyreon runtime. Generated code in it would shadow the names the runtime sources resolve from kotlin.* (an app model named Error, Pair or Result breaks them). Use a package of your own, e.g. --kotlin-package=com.example.app.generated.`,
    )
  }
  const sourceAbs = resolve(options.source)
  const outAbs = resolve(options.out)
  const ext = outputExtension(options.target)

  const inputs = findTsxFiles(sourceAbs)
  // What this build compiles decides who declares a type one file imports from another (#4949).
  const compiledModules = inputs.filter((f) => !isWebOnlyEntry(readFileSync(f, 'utf8')))
  const warnings: BuildResult['warnings'] = []
  const outputs: BuildResult['outputs'] = []
  const skippedWebEntries: string[] = []

  // ONE module index for the whole build, with its real input set: what each file's imports bind in its siblings (each
  // sibling read once), which files declare what, and which exports another compiled file imports.
  const moduleIndex = createModuleIndex({ compiledModules, otherModules: findOtherScripts(sourceAbs, compiledModules) })
  const compiler = options.compiler ?? { transform }
  for (const input of inputs) {
    const code = readFileSync(input, 'utf8')
    // Web entry points (mount/hydrateRoot against the DOM) have no native
    // equivalent — skip them instead of emitting `document.getElementById`
    // into Swift/Kotlin, which can't compile.
    if (isWebOnlyEntry(code)) {
      skippedWebEntries.push(input)
      continue
    }
    const result = compiler.transform(code, {
      target: options.target,
      // The real path, so a parse error names the file the user has open
      // rather than the compiler's in-memory default.
      filename: input,
      moduleIndex,
      compiledModules,
      ...(options.fonts ? { fonts: options.fonts } : {}),
    })
    for (const w of result.warnings) warnings.push({ file: input, warning: w })

    const relPath = relative(sourceAbs, input)
    // foo/bar.tsx → foo/bar.swift (or .kt). Replace path separators
    // with the platform's separator so Windows builds aren't broken.
    const outPath = join(outAbs, relPath.replace(/\.tsx$/, ext)).split('/').join(sep)
    mkdirSync(dirname(outPath), { recursive: true })
    const packageHeader =
      options.target === 'kotlin' && options.kotlinPackage
        ? `package ${options.kotlinPackage}\n\n`
        : ''
    // `@file:OptIn(...)` file annotations MUST precede the package
    // directive. `combinedClickable` (<Press onLongPress>) is an
    // experimental foundation API on the examples' Compose BOM — device
    // build-found: it compiles nowhere without the opt-in. FQN keeps it
    // import-free. Only emitted when the file actually uses it.
    const fileAnnotations =
      options.target === 'kotlin' && result.code.includes('.combinedClickable(')
        ? '@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)\n\n'
        : ''
    const finalCode =
      fileAnnotations +
      packageHeader +
      sourceMapHeader(input) +
      importHeader(options.target) +
      (options.target === 'kotlin' ? conditionalKotlinImports(result.code) : '') +
      result.code
    writeFileSync(outPath, finalCode, 'utf8')
    outputs.push({ source: input, output: outPath, code: finalCode })
  }

  // Each file compiled alone; a module-visible name or a type two outputs declare is only visible across them.
  const emitted = outputs.map((o) => ({ file: o.source, code: o.code }))
  warnings.push(...duplicateBindingWarnings(options.target, emitted))
  warnings.push(...duplicateTypeWarnings(options.target, emitted))

  return { filesCompiled: outputs.length, warnings, outputs, skippedWebEntries }
}
