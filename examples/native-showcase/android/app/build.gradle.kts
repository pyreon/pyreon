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
        applicationId = "com.pyreon.PyreonShowcase"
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

    sourceSets {
        getByName("main") {
            kotlin {
                // The base runtime + router the generated Kotlin imports.
                directories.add("../../../../packages/native/runtime-kotlin/src/main/kotlin")
                directories.add("../../../../packages/native/router-kotlin/src/main/kotlin")
            }
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.11.01"))
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.runtime:runtime-saveable")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-ui:1.11.1")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.compose.material:material")

    androidTestImplementation(platform("androidx.compose:compose-bom:2026.11.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    // One process per test + `pm clear` before each (clearPackageData above).
    androidTestUtil("androidx.test:orchestrator:1.6.1")
    androidTestUtil("androidx.test.services:test-services:1.6.0")
}

// Compile ../../src/TodayApp.tsx → app/src/main/kotlin/com/pyreon/generated/
// before every build.
tasks.register<Exec>("pyreonCompile") {
    // The app root (examples/native-showcase): android/app → android → root.
    workingDir = projectDir.parentFile.parentFile
    commandLine("bash", "scripts/build-android.sh")
}

tasks.named("preBuild") {
    dependsOn("pyreonCompile")
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}
