// App module Gradle build — single-activity Compose app for the
// Tasks showcase. Mirror of `native-router-demo-android/app/build.gradle.kts`
// (#1455 — same source-set wiring for @pyreon/native-router-kotlin).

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
        applicationId = "com.pyreon.PyreonTasks"
        minSdk = 26
        targetSdk = 36
        versionCode = pyreonVersionCode()
        versionName = pyreonVersion("MARKETING_VERSION")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Every instrumented test starts from a fresh-install app state: the
        // orchestrator (testOptions below) runs each test in its own process and
        // `pm clear`s the app first. The instrumentation shares the app's
        // process, so wiping files from a @Before would not be enough: a store
        // or reporter object built by an earlier test is still in memory. The
        // same guarantee as `launchFresh()` in the iOS suite (#4745), where a
        // crash report left by a failed first attempt broke the retry.
        testInstrumentationRunnerArguments["clearPackageData"] = "true"
        // CI (GitHub Actions sets CI=true) tells the device tests they run on the
        // gate's emulator image, where tolerated gaps become failures:
        // PyreonWebViewDocumentStartTest requires DOCUMENT_START_SCRIPT there.
        if (System.getenv("CI") == "true") testInstrumentationRunnerArguments["pyreonCi"] = "true"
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

    // Source-set wiring for @pyreon/native-router-kotlin — same as
    // native-router-demo-android (#1455). The router-kotlin package
    // ships source-only (no Gradle module / no AAR) so consumers
    // either copy the .kt files in or add the package's
    // `src/main/kotlin/` as an additional source root.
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
                directories.add("../../../../packages/fundamentals/http/native/kotlin")
                directories.add("../../../../packages/fundamentals/hooks/native/kotlin")
                // Flow-native device proof (FlowScreen): PyreonFlowState + the edge geometry/canvas.
                directories.add("../../../../packages/fundamentals/flow/native/kotlin")
                // Added with the ToolkitScreen. The stub gate knows these types
                // and the real Gradle build does not until their co-source is
                // on the source set — which is exactly the gap a stub cannot
                // see, and why the device gate caught it and nothing else did.
                directories.add("../../../../packages/core/sized-map/native/kotlin")
                directories.add("../../../../packages/fundamentals/sync/native/kotlin")
                directories.add("../../../../packages/fundamentals/toast/native/kotlin")
                directories.add("../../../../packages/fundamentals/a11y/native/kotlin")
                directories.add("../../../../packages/fundamentals/dnd/native/kotlin")
                directories.add("../../../../packages/fundamentals/table/native/kotlin")
                directories.add("../../../../packages/fundamentals/storage/native/kotlin")
                // useOidc (LoginPage SSO panel): the native OIDC session + its Android browser edge.
                directories.add("../../../../packages/fundamentals/auth/native/kotlin")
            }
        }
    }
}

dependencies {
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
    implementation("androidx.compose.runtime:runtime-saveable")
    // Deps required by the runtime-kotlin srcDir sources + M2 material
    // for the emit header's `import androidx.compose.material.*`.
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    // PyreonWebSocketOkHttp.kt (in the runtime-kotlin srcDir above) imports
    // okhttp3 — the default websocket transport backing the TS-side
    // ws.connect(). Every app compiling the runtime srcDir needs the dep,
    // websockets used or not (the srcDir compiles all runtime sources).
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    // media3 — PyreonVideoPlayerAndroid.kt (in the runtime-kotlin srcDir
    // above) imports androidx.media3.* for the <Video> primitive. Same deal
    // as okhttp: every app compiling the srcDir needs the artifacts, video
    // used or not; R8 strips the unused classes from release builds.
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-ui:1.11.1")
    // <Icon> emit references Icons.Filled.* at compile time — the small
    // core set only (never -extended; PR-1.3's curated map is core-only).
    implementation("androidx.compose.material:material-icons-core")
    // Remote <Image src="http…"> → Coil's AsyncImage.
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
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.compose.material:material")

    // The BOM pins versions PER CONFIGURATION — the implementation-
    // scoped platform() above does NOT reach androidTest's classpath,
    // so without this line ui-test-junit4 resolves VERSIONLESS
    // ("Could not find androidx.compose.ui:ui-test-junit4:" — the
    // first device-CI run to reach dependency resolution caught it).
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.09.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    // The hosted editors live INSIDE a WebView, whose content is not in Compose semantics. UiAutomator reads it
    // through the accessibility tree and types into it with real key events, which is what a user does.
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.4.1")
    // One process per test + `pm clear` before each (clearPackageData above).
    // test-services is what runs the `pm clear` on the device.
    androidTestUtil("androidx.test:orchestrator:1.6.1")
    androidTestUtil("androidx.test.services:test-services:1.6.0")
}

// <WebView>: @pyreon/primitives' use-gated source roots — the host (kotlin-webview-host)
// and its document start (kotlin-webview: PyreonWebViewDocumentStartWebkit.kt, which
// calls androidx.webkit, declared in dependencies above). Their own block, apart from
// the main source-root list, and added with `directories` (AGP 9 deprecates `srcDir`).
android {
    sourceSets {
        getByName("main") {
            kotlin {
                directories.add("../../../../packages/core/primitives/native/kotlin-webview-host")
                directories.add("../../../../packages/core/primitives/native/kotlin-webview")
            }
        }
    }
}

tasks.register<Exec>("pyreonCompile") {
    // The app root (examples/native-tasks): android/app → android → root.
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
