// App module Gradle build — single-activity Compose app for the
// Router demo. Mirror of `native-counter/android/app/build.gradle.kts`
// plus an additional source-set directory for @pyreon/native-router-
// kotlin's Kotlin sources (since router-kotlin ships as source-only,
// no Gradle module).
//
// Phase R1 contract: this Android app uses the SHARED
// `examples/native-router-demo/src/RouterApp.tsx` source, with the
// router runtime sourced directly from the workspace package's
// `src/main/kotlin/` directory.

plugins {
    id("com.android.application")
    kotlin("plugin.serialization")
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
}

// ── The app's ONE version source: ../version.xcconfig ──
// The iOS build reads the same file (ios/project.yml `configFiles`), so a release
// bump is one edit: MARKETING_VERSION is versionName and CFBundleShortVersionString,
// CURRENT_PROJECT_VERSION is versionCode and CFBundleVersion.
val pyreonVersionFile = rootProject.file("../version.xcconfig")

fun pyreonVersion(key: String): String {
    if (!pyreonVersionFile.exists()) {
        throw GradleException("[Pyreon] ${pyreonVersionFile.path} is missing. It is the app's one version source (MARKETING_VERSION, CURRENT_PROJECT_VERSION), shared with the iOS build.")
    }
    val value = pyreonVersionFile.readLines()
        .map { it.substringBefore("//").trim() }
        .firstOrNull { it.contains("=") && it.substringBefore("=").trim() == key }
        ?.substringAfter("=")
        ?.trim()
    if (value.isNullOrEmpty()) {
        throw GradleException("[Pyreon] ${pyreonVersionFile.path} sets no $key. Add the line: $key = <value>")
    }
    return value
}

fun pyreonVersionCode(): Int {
    val raw = pyreonVersion("CURRENT_PROJECT_VERSION")
    val code = raw.toIntOrNull()
    if (code == null || code < 1 || code > 2100000000) {
        throw GradleException("[Pyreon] CURRENT_PROJECT_VERSION in ${pyreonVersionFile.path} is \"$raw\". It is the Android versionCode as well, so it must be a whole number from 1 to 2100000000.")
    }
    return code
}

android {
    namespace = "com.pyreon"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.pyreon.PyreonRouterDemo"
        minSdk = 26
        targetSdk = 36
        versionCode = pyreonVersionCode()
        versionName = pyreonVersion("MARKETING_VERSION")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Every instrumented test starts from a fresh-install app state: the
        // orchestrator (testOptions below) runs each test in its own process and
        // `pm clear`s the app first. See native-tasks/android/app/build.gradle.kts.
        testInstrumentationRunnerArguments["clearPackageData"] = "true"
    }

    testOptions {
        execution = "ANDROIDX_TEST_ORCHESTRATOR"
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Pull @pyreon/native-router-kotlin's sources into THIS module's
    // main source set. The router-kotlin package ships source-only
    // (no Gradle module / no AAR) so consumers either copy the .kt
    // files in or — like here — add the package's `src/main/kotlin/`
    // as an additional Kotlin source root. Mirror of the iOS side's
    // `packages: PyreonRouter: path: ../../packages/native/router-swift`
    // SPM declaration in `native-router-demo/ios/project.yml`.
    sourceSets {
        getByName("main") {
            kotlin {
                directories.add("../../../../packages/native/runtime-kotlin/src/main/kotlin")
                directories.add("../../../../packages/native/router-kotlin/src/main/kotlin")
                directories.add("../../../../packages/fundamentals/form/native/kotlin")
                directories.add("../../../../packages/fundamentals/store/native/kotlin")
                directories.add("../../../../packages/fundamentals/state-tree/native/kotlin")
                directories.add("../../../../packages/fundamentals/machine/native/kotlin")
                directories.add("../../../../packages/fundamentals/i18n/native/kotlin")
                directories.add("../../../../packages/fundamentals/permissions/native/kotlin")
                directories.add("../../../../packages/fundamentals/query/native/kotlin")
                directories.add("../../../../packages/fundamentals/storage/native/kotlin")
                directories.add("../../../../packages/fundamentals/hooks/native/kotlin")
                directories.add("../../../../packages/fundamentals/hooks/native/kotlin-background")
            }
        }
    }
}

dependencies {
    // Compose BOM — same version as native-todomvc/android and
    // native-counter/android for consistency across the Android
    // example fleet.
    // COMPILE-SDK CEILING. AGP 9.4 supports compileSdk 37 at most, and an
    // androidx artifact declares its own `minCompileSdk` in AAR metadata — a
    // dependency above the ceiling fails `checkDebugAarMetadata`, not the
    // compile. compose 1.12 (compose-bom 2026.08.00+) and androidx.core 1.19
    // need 37, which is why this app compiles against 37.
    implementation(platform("androidx.compose:compose-bom:2026.09.00"))
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.runtime:runtime-saveable")
    // Deps required by the runtime-kotlin srcDir sources + M2 material
    // for the emit header's `import androidx.compose.material.*`.
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    // TWO runtime sources in the runtime-kotlin srcDir import okhttp3:
    // PyreonWebSocketOkHttp.kt (the default transport behind the TS-side
    // ws.connect()) and PyreonHttpOkHttp.kt (the executor behind a
    // `useFetch(url, { method })` — the HTTP layer had NO Android edge at all
    // until it was written). Every app compiling the runtime srcDir needs the
    // dep whether or not it uses either (the srcDir compiles all sources).
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    // media3 — PyreonVideoPlayerAndroid.kt (in the runtime-kotlin srcDir
    // above) imports androidx.media3.* for the <Video> primitive. Same deal
    // as okhttp: every app compiling the srcDir needs the artifacts, video
    // used or not; R8 strips the unused classes from release builds.
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-ui:1.11.1")
    // Media-row remote image: the emit lowers <Image src="http…"> to
    // Coil's AsyncImage composable (build.ts adds the conditional
    // import; the DEP lives here — an emit whose import resolves but
    // whose artifact is missing fails only at the real gradle build,
    // the stub-masked-symbol class).
    implementation("io.coil-kt.coil3:coil-compose:3.6.3")
    // Coil 3 has no network fetcher by default: without this an http(s)
    // model renders nothing. Rides the okhttp artifact this file declares.
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    implementation("androidx.core:core-ktx:1.19.1")
    // useBiometrics: BiometricManager + BiometricPrompt (PyreonBiometricsAndroid.kt).
    implementation("androidx.biometric:biometric:1.1.0")
    // <WebView> document start — the use-gated primitives/native/kotlin-webview source root
    // (below) calls androidx.webkit. No R8 rule
    // needed here: this app's builds are not minified.
    implementation("androidx.webkit:webkit:1.18.0")
    // useBackgroundTasks (src/BackgroundPage.tsx) — its WorkManager edge is a USE-gated source dir
    // (hooks' pyreon.native.kotlinOptIn, srcDir above): an app wires it, this artifact and its R8 rules
    // only when it uses the hook. `pyreon-native wire` does that for a scaffolded app; this example
    // lists its srcDirs by hand, so it declares the artifact by hand too (debug-only: no R8 rules).
    implementation("androidx.work:work-runtime:2.10.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.compose.material:material")
    // <Icon> and <Tab icon> emit Icons.Filled.* at compile time — the small core
    // set only (never -extended; the canonical ICON_MAP is core-only).
    implementation("androidx.compose.material:material-icons-core")

    // Instrumented-test deps. Same as the other Android examples.
    // The BOM pins versions PER CONFIGURATION — the implementation-
    // scoped platform() above does NOT reach androidTest's classpath,
    // so without this line ui-test-junit4 resolves VERSIONLESS
    // ("Could not find androidx.compose.ui:ui-test-junit4:" — the
    // first device-CI run to reach dependency resolution caught it).
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.09.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    // BackgroundTasksInstrumentedTest: WorkManager's synchronous test instance + TestDriver.
    androidTestImplementation("androidx.work:work-testing:2.10.1")
    // UiAutomator: the web-tab test taps a link INSIDE a WebView, which Compose
    // semantics cannot see (same artifact as native-tasks).
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.4.1")
    // One process per test + `pm clear` before each (clearPackageData above).
    androidTestUtil("androidx.test:orchestrator:1.6.1")
    androidTestUtil("androidx.test.services:test-services:1.6.0")
}

// <WebView>, <Audio>, <Video>: @pyreon/primitives' use-gated source roots — the hosts
// (kotlin-webview-host, kotlin-audio, kotlin-video) and the WebView document start
// (kotlin-webview: PyreonWebViewDocumentStartWebkit.kt, which calls androidx.webkit,
// declared in dependencies above). Their own block, apart from the main source-root
// list, and added with `directories` (AGP 9 deprecates `srcDir`).
android {
    sourceSets {
        getByName("main") {
            kotlin {
                directories.add("../../../../packages/core/primitives/native/kotlin-webview-host")
                directories.add("../../../../packages/core/primitives/native/kotlin-webview")
                directories.add("../../../../packages/core/primitives/native/kotlin-audio")
                directories.add("../../../../packages/core/primitives/native/kotlin-video")
            }
        }
    }
}

tasks.register<Exec>("pyreonCompile") {
    // The app root (examples/native-router-demo): android/app → android → root.
    workingDir = projectDir.parentFile.parentFile
    commandLine("bash", "scripts/build-android.sh")
}

tasks.named("preBuild") {
    dependsOn("pyreonCompile")
}

// Kotlin 2.4 turned the `kotlinOptions` DSL into a hard ERROR, not a
// deprecation: "Using 'jvmTarget: String' is an error. Please migrate to the
// compilerOptions DSL." (https://kotl.in/u1r8ln)
//
// This replaces it. It sits OUTSIDE `android { }` deliberately — it configures
// the Kotlin extension, not AGP. The enum is fully qualified so the file needs
// no top-of-script `import`, which in a .kts must precede even `plugins { }`.
kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}
