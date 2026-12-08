// Smoke tests for PyreonBackgroundTasks — the pure half of
// `useBackgroundTasks()` (BG-1). Dependency-free `check(...)` harness; runs via
// `verify-kotlin.ts --service=PyreonBackgroundTasks`.
//
// The scheduler is a recording fake: WorkManager itself is device-tested in
// examples/native-router-demo (BackgroundTasksInstrumentedTest, with
// androidx.work.testing). This file holds the contract both of them rely on:
// what is enqueued, how a worker run finds its handler, and that the
// process-wide registry drains.

package com.pyreon.runtime

class RecordingScheduler : PyreonWorkScheduler {
    val calls = mutableListOf<String>()
    override fun enqueueOnce(name: String) { calls += "once:$name" }
    override fun enqueuePeriodic(name: String, everyMinutes: Long) { calls += "periodic:$name:$everyMinutes" }
    override fun cancel(name: String) { calls += "cancel:$name" }
}

fun testScheduleEnqueuesAndRunsOnce() {
    val s = RecordingScheduler()
    val bg = PyreonBackgroundTasks(s)
    var hits = 0
    bg.schedule("sync") { hits++ }
    check(s.calls == listOf("once:sync")) { "schedule enqueues one-off work: ${s.calls}" }
    check(bg.isScheduled("sync")) { "scheduled until it runs" }
    check(PyreonBackgroundTaskRegistry.owner("sync") === bg) { "the worker can find the owner" }
    check(PyreonBackgroundTaskRegistry.owner("sync")!!.runTask("sync")) { "a worker run reports it ran" }
    check(hits == 1) { "the handler ran once" }
    check(bg.runs.value == 1L && bg.lastRun.value == "sync") { "runs/lastRun: ${bg.runs.value} ${bg.lastRun.value}" }
    check(!bg.isScheduled("sync")) { "a one-off leaves once it ran" }
    check(PyreonBackgroundTaskRegistry.owner("sync") == null) { "a one-off run releases its name" }
    check(!bg.runTask("sync")) { "a second run of a finished one-off reports not run" }
    check(hits == 1) { "and does not call the handler again" }
}

fun testScheduleReplacesTheHandler() {
    val bg = PyreonBackgroundTasks(RecordingScheduler())
    val seen = mutableListOf<String>()
    bg.schedule("job") { seen += "first" }
    bg.schedule("job") { seen += "second" }
    bg.runTask("job")
    check(seen == listOf("second")) { "the newest handler wins (REPLACE): $seen" }
}

fun testPeriodicKeepsRunningAndClampsToFifteen() {
    val s = RecordingScheduler()
    val bg = PyreonBackgroundTasks(s)
    var hits = 0
    bg.schedulePeriodic("refresh", 5) { hits++ }
    check(s.calls == listOf("periodic:refresh:15")) { "the interval is clamped to WorkManager's 15 min: ${s.calls}" }
    bg.runTask("refresh")
    bg.runTask("refresh")
    check(hits == 2 && bg.runs.value == 2L) { "periodic runs repeatedly: hits=$hits runs=${bg.runs.value}" }
    check(bg.isScheduled("refresh")) { "a periodic task stays scheduled" }
    bg.cancel("refresh")
    check(s.calls.last() == "cancel:refresh") { "cancel reaches the platform: ${s.calls}" }
    check(!bg.isScheduled("refresh") && PyreonBackgroundTaskRegistry.owner("refresh") == null) { "cancel releases" }
    bg.cancel("refresh")
    check(s.calls.count { it == "cancel:refresh" } == 1) { "cancelling an unknown name is a no-op" }
}

fun testDisposeReleasesOnlyItsOwnNames() {
    val a = PyreonBackgroundTasks(RecordingScheduler())
    val b = PyreonBackgroundTasks(RecordingScheduler())
    a.schedule("shared") {}
    b.schedule("shared") {}
    a.schedulePeriodic("only-a", 30) {}
    a.dispose()
    check(PyreonBackgroundTaskRegistry.owner("shared") === b) { "a newer owner's claim survives the old owner's dispose" }
    check(PyreonBackgroundTaskRegistry.owner("only-a") == null) { "dispose releases the container's names" }
    b.dispose()
    check(PyreonBackgroundTaskRegistry.size() == 0) { "the registry drains: ${PyreonBackgroundTaskRegistry.size()} left" }
}

fun testReactiveFieldShapes() {
    val bg = PyreonBackgroundTasks(RecordingScheduler())
    for (name in listOf("runs", "lastRun", "scheduled")) {
        val t = bg::class.members.first { it.name == name }.returnType.toString()
        check(t.contains("MutableState")) { "$name MUST be a Compose MutableState. Actual: $t" }
    }
}

fun main() {
    testScheduleEnqueuesAndRunsOnce()
    testScheduleReplacesTheHandler()
    testPeriodicKeepsRunningAndClampsToFifteen()
    testDisposeReleasesOnlyItsOwnNames()
    testReactiveFieldShapes()
    println("[PyreonBackgroundTasksTest] all smoke tests passed")
}
