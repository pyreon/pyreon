// Smoke tests for PyreonGeolocation — the Compose `useGeolocation` reactive
// location container. Dependency-free `check(...)` harness; runs via
// `verify-kotlin.ts --service=PyreonGeolocation`.
//
// Scope: the PURE state machine + the injected-source lifecycle (idempotent
// start/stop, fix/authorization/error wiring). The real
// FusedLocationProviderClient source is the app's / Android-CI's
// responsibility — not exercised here, matching PyreonNetworkStatus's
// injected-source test boundary.

package com.pyreon.runtime

/** A clock the test moves: it fires what is due, in milliseconds. */
private class PositionClock : PyreonScheduler {
    private var now = 0L
    private var next = 0
    private val work = LinkedHashMap<Int, Pair<Long, () -> Unit>>()
    val waiting: Int get() = work.size

    override fun schedule(milliseconds: Long, work: () -> Unit): Int {
        next++
        this.work[next] = Pair(now + milliseconds, work)
        return next
    }

    override fun cancel(token: Int) { work.remove(token) }

    fun pass(milliseconds: Long) {
        now += milliseconds
        for ((token, due) in LinkedHashMap(work)) if (due.first <= now) {
            work.remove(token)
            due.second()
        }
    }
}

private fun watching(clock: PositionClock, options: PyreonGeolocationOptions): Pair<PyreonGeolocation, GeolocationHandlers> {
    val loc = PyreonGeolocation(options, clock)
    var handlers: GeolocationHandlers? = null
    loc.start { h -> handlers = h; {} }
    return Pair(loc, handlers!!)
}

fun testGeoTimeoutSetsErrorAndTheWatchGoesOn() {
    val clock = PositionClock()
    val (loc, source) = watching(clock, PyreonGeolocationOptions(timeout = 5000.0))
    clock.pass(4999)
    check(loc.error.value == null) { "no error before the timeout" }
    clock.pass(1)
    check(loc.error.value is PyreonGeolocationTimeout) { "the timeout sets error" }
    check(loc.error.value?.message == "[Pyreon] useGeolocation: no position within 5000 ms") { "the message names the time" }
    check(loc.isTracking) { "the watch goes on after a timeout" }
    source.onFix(1.0, 2.0, null)
    check(loc.latitude.value == 1.0 && loc.error.value == null) { "a later position is taken and clears the error" }
}

fun testGeoFirstPositionOrErrorEndsTheWait() {
    val clock = PositionClock()
    val (loc, source) = watching(clock, PyreonGeolocationOptions(timeout = 5000.0))
    source.onFix(1.0, 2.0, null)
    check(clock.waiting == 0) { "a position ends the wait" }
    clock.pass(60_000)
    check(loc.error.value == null) { "no timeout after a position" }

    val failure = RuntimeException("gps off")
    val (failed, broken) = watching(clock, PyreonGeolocationOptions(timeout = 5000.0))
    broken.onError(failure)
    clock.pass(60_000)
    check(failed.error.value === failure) { "a timeout does not replace the source's own error" }
}

fun testGeoTimeoutCountsFromThePermission() {
    val clock = PositionClock()
    val loc = PyreonGeolocation(PyreonGeolocationOptions(timeout = 5000.0), clock)
    var source: GeolocationHandlers? = null
    loc.start { h -> h.onAuthorization(false); source = h; {} }
    clock.pass(60_000)
    check(loc.error.value == null) { "the time of the permission prompt does not count" }
    source!!.onAuthorization(true)
    clock.pass(4999)
    check(loc.error.value == null) { "the wait starts with the permission" }
    clock.pass(1)
    check(loc.error.value is PyreonGeolocationTimeout) { "and ends after the timeout" }
}

fun testGeoStopEndsTheWaitAndStartBeginsAnother() {
    val clock = PositionClock()
    val loc = PyreonGeolocation(PyreonGeolocationOptions(timeout = 5000.0), clock)
    loc.start { _ -> {} }
    loc.stop()
    check(clock.waiting == 0) { "stop() leaves no timer behind" }
    loc.start { _ -> {} }
    clock.pass(5000)
    check(loc.error.value is PyreonGeolocationTimeout) { "a second start() waits again" }
    loc.stop()
    check(loc.error.value is PyreonGeolocationTimeout) { "stop() keeps error" }
    loc.start { _ -> {} }
    check(loc.error.value == null) { "a new start() has no error yet" }
}

fun testGeoWithoutTimeoutNothingIsScheduled() {
    val clock = PositionClock()
    for (options in listOf(PyreonGeolocationOptions(), PyreonGeolocationOptions(timeout = Double.POSITIVE_INFINITY), PyreonGeolocationOptions(timeout = Double.NaN))) {
        watching(clock, options)
        check(clock.waiting == 0) { "no timer for timeout ${options.timeout}" }
    }
    // Past what an integer of milliseconds holds: the longest wait of a browser's timer.
    watching(clock, PyreonGeolocationOptions(timeout = 1e300))
    clock.pass(2_147_483_647)
    check(clock.waiting == 0) { "a huge timeout is the longest one" }
}

fun testGeoMaximumAge() {
    check(PyreonGeolocationOptions().accepts(1e9)) { "without maximumAge every position is taken" }
    val minute = PyreonGeolocationOptions(maximumAge = 60_000.0)
    check(minute.accepts(60_000.0) && !minute.accepts(60_001.0)) { "maximumAge is the oldest age taken" }
    for (none in listOf(0.0, -5.0)) {
        val options = PyreonGeolocationOptions(maximumAge = none)
        check(options.accepts(0.0) && options.accepts(-10.0) && !options.accepts(1.0)) { "maximumAge $none takes only a new position" }
    }
}

fun testGeoSourceSeesTheOptions() {
    val (_, source) = watching(PositionClock(), PyreonGeolocationOptions(enableHighAccuracy = false, maximumAge = 1.0))
    check(source.options.enableHighAccuracy == false && source.options.maximumAge == 1.0) { "a source reads what the app asked for" }
}

fun testGeoInitialState() {
    val loc = PyreonGeolocation()
    check(loc.latitude.value == null) { "latitude starts null" }
    check(loc.longitude.value == null) { "longitude starts null" }
    check(loc.accuracy.value == null) { "accuracy starts null" }
    check(!loc.isAuthorized.value) { "isAuthorized starts false" }
    check(loc.error.value == null) { "error starts null" }
    check(!loc.isTracking) { "isTracking starts false" }
}

fun testGeoUpdateSetsFix() {
    val loc = PyreonGeolocation()
    loc.update(50.0755, 14.4378, 12.5)
    check(loc.latitude.value == 50.0755) { "latitude set" }
    check(loc.longitude.value == 14.4378) { "longitude set" }
    check(loc.accuracy.value == 12.5) { "accuracy set" }
}

fun testGeoUpdateClearsPriorError() {
    val loc = PyreonGeolocation()
    loc.fail(RuntimeException("gps off"))
    check(loc.error.value != null) { "error set" }
    loc.update(1.0, 2.0)
    check(loc.error.value == null) { "a fix clears the prior error" }
}

fun testGeoAuthorizeFlips() {
    val loc = PyreonGeolocation()
    loc.authorize(true)
    check(loc.isAuthorized.value) { "authorize(true) → granted" }
    loc.authorize(false)
    check(!loc.isAuthorized.value) { "authorize(false) → denied" }
}

fun testGeoFailKeepsLastFix() {
    val loc = PyreonGeolocation()
    loc.update(10.0, 20.0, 5.0)
    loc.fail(RuntimeException("timeout"))
    check(loc.error.value != null) { "fail() sets error" }
    // stale-while-error: the last fix survives a failure
    check(loc.latitude.value == 10.0) { "fail() keeps the last latitude" }
    check(loc.longitude.value == 20.0) { "fail() keeps the last longitude" }
}

fun testGeoStartWiresInjectedSource() {
    val loc = PyreonGeolocation()
    var handlers: GeolocationHandlers? = null
    var unregistered = false
    loc.start { h ->
        handlers = h
        { unregistered = true }
    }
    check(loc.isTracking) { "start() begins tracking" }
    // App's source forwards a fix + an authorization through the handlers:
    handlers!!.onAuthorization(true)
    check(loc.isAuthorized.value) { "onAuthorization handler drives authorize()" }
    handlers!!.onFix(1.5, 2.5, 3.5)
    check(loc.latitude.value == 1.5) { "onFix handler drives update()" }
    check(loc.accuracy.value == 3.5) { "onFix forwards accuracy" }
    loc.stop()
    check(unregistered) { "stop() invokes the unregister thunk" }
    check(!loc.isTracking) { "stop() ends tracking" }
}

fun testGeoStartIsIdempotent() {
    val loc = PyreonGeolocation()
    var registrations = 0
    val register: (GeolocationHandlers) -> (() -> Unit) = { _ ->
        registrations++
        {}
    }
    loc.start(register)
    loc.start(register) // second call while tracking → no-op
    check(registrations == 1) { "start() is idempotent" }
}

/** Double-`stop()` after a `start()` invokes the unregister thunk exactly
 * once. Lifecycle hardening — mirrors PyreonNetworkStatus's double-stop. */
fun testGeoDoubleStopIsNoop() {
    val loc = PyreonGeolocation()
    var unregistrations = 0
    loc.start { _ -> { unregistrations++ } }
    loc.stop()
    loc.stop() // second call → no-op
    check(!loc.isTracking) { "lifecycle stable across double-stop" }
    check(unregistrations == 1) { "double-stop unregisters exactly once" }
}

/** `stop()` before any `start()` is a safe no-op. */
fun testGeoStopBeforeStartIsNoop() {
    val loc = PyreonGeolocation()
    loc.stop() // must not crash
    check(!loc.isTracking) { "bare stop() leaves not-tracking" }
}

/**
 * `start() → stop() → start()` cycle works — `stop()` resets the lifecycle
 * so a subsequent `start()` re-invokes `register`. Bisect-verified:
 * removing the `started = false` reset in `stop()` makes the second
 * `start()` a silent no-op (`registrations == 1`).
 */
fun testGeoStartStopStartCycle() {
    val loc = PyreonGeolocation()
    var registrations = 0
    var unregistrations = 0
    val register: (GeolocationHandlers) -> (() -> Unit) = { _ ->
        registrations++
        { unregistrations++ }
    }
    loc.start(register)
    loc.stop()
    loc.start(register) // must succeed; would no-op if stop() didn't reset
    check(loc.isTracking) { "second start() re-enabled tracking" }
    loc.stop()
    check(registrations == 2) { "start/stop/start re-registers cleanly" }
    check(unregistrations == 2) { "each start has exactly one matching unregister" }
}

/**
 * The reactive fields MUST be Compose `MutableState`; `isTracking` MUST be
 * a plain Boolean (lifecycle flag, not Compose-reactive). Mirrors
 * PyreonNetworkStatus's shape contract.
 */
fun testGeoReactiveFieldShapes() {
    val loc = PyreonGeolocation()
    for (name in listOf("latitude", "longitude", "accuracy", "isAuthorized", "error")) {
        val t = loc::class.members.first { it.name == name }.returnType.toString()
        check(t.contains("MutableState")) { "$name MUST be a Compose MutableState. Actual: $t" }
    }
    val trackingType = loc::class.members.first { it.name == "isTracking" }.returnType.toString()
    check(trackingType == "kotlin.Boolean") {
        "isTracking must return plain kotlin.Boolean (lifecycle flag). Actual: $trackingType"
    }
}

fun main() {
    testGeoTimeoutSetsErrorAndTheWatchGoesOn()
    testGeoFirstPositionOrErrorEndsTheWait()
    testGeoTimeoutCountsFromThePermission()
    testGeoStopEndsTheWaitAndStartBeginsAnother()
    testGeoWithoutTimeoutNothingIsScheduled()
    testGeoMaximumAge()
    testGeoSourceSeesTheOptions()
    testGeoInitialState()
    testGeoUpdateSetsFix()
    testGeoUpdateClearsPriorError()
    testGeoAuthorizeFlips()
    testGeoFailKeepsLastFix()
    testGeoStartWiresInjectedSource()
    testGeoStartIsIdempotent()
    testGeoDoubleStopIsNoop()
    testGeoStopBeforeStartIsNoop()
    testGeoStartStopStartCycle()
    testGeoReactiveFieldShapes()
    println("[PyreonGeolocationTest] all smoke tests passed")
}
