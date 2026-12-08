// Smoke tests for PyreonSecureStorage — the imperative secret store.
// Dependency-free `check(...)` harness; runs via
// `verify-kotlin.ts --service=PyreonSecureStorage`.
//
// Scope: the facade contract over the in-memory backend (write/read/remove/
// contains round-trip + idempotent delete), KEY-FIRST (`write(key, value)`
// — the cross-platform contract; value-first was a positional-emit
// swapped-args hazard). The real KeystoreSecureBackend is Android-bound
// (PyreonSecureStorageAndroid.kt, typecheck-only gate) and device-asserted
// in the router-demo instrumented test.

package com.pyreon.runtime

fun testSecureWriteReadRoundTrip() {
    val store = PyreonSecureStorage(InMemorySecureBackend())
    check(store.read("auth") == null) { "absent key reads null" }
    check(!store.contains("auth")) { "absent key: contains false" }
    check(store.write("auth", "ey.token")) { "write returns true (KEY first)" }
    check(store.read("auth") == "ey.token") { "read returns the written secret" }
    check(store.contains("auth")) { "present key: contains true" }
}

fun testSecureOverwrite() {
    val store = PyreonSecureStorage(InMemorySecureBackend())
    store.write("k", "first")
    store.write("k", "second")
    check(store.read("k") == "second") { "write overwrites" }
}

fun testSecureRemove() {
    val store = PyreonSecureStorage(InMemorySecureBackend())
    store.write("k", "secret")
    check(store.contains("k")) { "present before remove" }
    check(store.remove("k")) { "remove returns true" }
    check(store.read("k") == null) { "removed key reads null" }
    check(!store.contains("k")) { "removed key: contains false" }
}

fun testSecureRemoveAbsentIsIdempotent() {
    val store = PyreonSecureStorage(InMemorySecureBackend())
    check(store.remove("never-written")) { "remove of absent key is idempotent (true)" }
    check(store.read("never-written") == null) { "still absent" }
}

fun testSecureMultipleKeysIsolated() {
    val store = PyreonSecureStorage(InMemorySecureBackend())
    store.write("a", "a-val")
    store.write("b", "b-val")
    check(store.read("a") == "a-val") { "key a isolated" }
    check(store.read("b") == "b-val") { "key b isolated" }
    store.remove("a")
    check(store.read("a") == null) { "removing a leaves b" }
    check(store.read("b") == "b-val") { "b survives a's removal" }
}

/**
 * The facade is backend-agnostic — a custom [PyreonSecureBackend] (here a
 * call-counting spy) is honored. Pins the pluggable-backend contract: every
 * facade method routes through the injected backend (so an app wiring
 * EncryptedSharedPreferences gets exactly these calls).
 */
fun testSecureFacadeRoutesThroughBackend() {
    var writes = 0
    var reads = 0
    var removes = 0
    val spy = object : PyreonSecureBackend {
        private val inner = InMemorySecureBackend()
        override fun write(key: String, value: String): Boolean {
            writes++; return inner.write(key, value)
        }
        override fun read(key: String): String? {
            reads++; return inner.read(key)
        }
        override fun remove(key: String): Boolean {
            removes++; return inner.remove(key)
        }
    }
    val store = PyreonSecureStorage(spy)
    store.write("k", "v")
    store.read("k")
    store.contains("k") // contains also routes through read
    store.remove("k")
    check(writes == 1) { "write routed once" }
    check(reads == 2) { "read + contains both route through backend.read" }
    check(removes == 1) { "remove routed once" }
}

/** Preferences that keep entries in a map — the stub Context's own throw. */
private class MapPrefs : android.content.SharedPreferences {
    val map = HashMap<String, String>()
    override fun getString(key: String, defValue: String?): String? = map[key] ?: defValue
    override fun edit(): android.content.SharedPreferences.Editor = object : android.content.SharedPreferences.Editor {
        override fun putString(key: String, value: String?): android.content.SharedPreferences.Editor {
            if (value == null) map.remove(key) else map[key] = value
            return this
        }
        override fun remove(key: String): android.content.SharedPreferences.Editor { map.remove(key); return this }
        override fun apply() {}
    }
}

/**
 * `location` names what two Keystore backends actually share: every alias writes the one
 * preferences file, so backends with different aliases report the SAME location (one removing an
 * entry removes the other's), and the file they open is the one the location names.
 */
fun testKeystoreLocationIsTheSharedFile() {
    val opened = ArrayList<String>()
    val prefs = MapPrefs()
    val ctx = object : android.content.Context() {
        override fun getSharedPreferences(name: String, mode: Int): android.content.SharedPreferences {
            opened.add(name)
            return prefs
        }
    }
    val app = KeystoreSecureBackend(ctx)
    val auth = KeystoreSecureBackend(ctx, keyAlias = "pyreon.auth")
    check(opened == listOf(KeystoreSecureBackend.PREFS_FILE, KeystoreSecureBackend.PREFS_FILE)) { "every alias opens the one file: $opened" }
    check(app.location == auth.location) { "two aliases over one file report one location: ${app.location} / ${auth.location}" }
    check(app.location == "android-keystore:${KeystoreSecureBackend.PREFS_FILE}") { "the location names the file: ${app.location}" }
    // What the shared location stands for: a removal through one backend removes the other's entry.
    prefs.map["k"] = "iv:ct"
    auth.remove("k")
    check(prefs.map["k"] == null) { "one alias removed the entry the other wrote" }
}

/**
 * #4981: the accessibility classes are the TS option values one for one (the emit writes
 * `PyreonSecureAccessibility.<value>`), and the Keystore store records the class it was given,
 * defaulting to the one Android provides anyway.
 */
fun testAccessibilityOption() {
    val names = PyreonSecureAccessibility.values().map { it.name }
    check(
        names == listOf(
            "afterFirstUnlock",
            "afterFirstUnlockThisDeviceOnly",
            "whenUnlocked",
            "whenUnlockedThisDeviceOnly",
            "whenPasscodeSetThisDeviceOnly",
        ),
    ) { "the classes are the useSecureStorage option values: $names" }
    val ctx = object : android.content.Context() {
        override fun getSharedPreferences(name: String, mode: Int): android.content.SharedPreferences = MapPrefs()
    }
    check(KeystoreSecureBackend(ctx).accessibility == PyreonSecureAccessibility.afterFirstUnlockThisDeviceOnly) {
        "the default class is afterFirstUnlockThisDeviceOnly"
    }
    val strict = KeystoreSecureBackend(ctx, accessibility = PyreonSecureAccessibility.whenUnlockedThisDeviceOnly)
    check(strict.accessibility == PyreonSecureAccessibility.whenUnlockedThisDeviceOnly) { "an explicit class is recorded" }
    // The factory the emit calls takes the class as its second argument.
    PyreonSecureStorage(ctx, PyreonSecureAccessibility.whenUnlockedThisDeviceOnly)
    PyreonSecureStorage(ctx)
}

fun main() {
    testAccessibilityOption()
    testKeystoreLocationIsTheSharedFile()
    testSecureWriteReadRoundTrip()
    testSecureOverwrite()
    testSecureRemove()
    testSecureRemoveAbsentIsIdempotent()
    testSecureMultipleKeysIsolated()
    testSecureFacadeRoutesThroughBackend()
    println("[PyreonSecureStorageTest] all smoke tests passed")
}
