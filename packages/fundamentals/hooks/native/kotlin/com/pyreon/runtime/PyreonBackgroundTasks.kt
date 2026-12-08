// PyreonBackgroundTasks — the Compose side of `useBackgroundTasks()` (BG-1).
// Mirrors the web hook and the Swift `PyreonBackgroundTasks` member for member:
//
//     bg.schedule(name, run)                    // once, as soon as allowed
//     bg.schedulePeriodic(name, minutes, run)   // every `minutes` (>= 15)
//     bg.cancel(name)
//     bg.isScheduled(name)                      // reactive
//     bg.runs.value / bg.lastRun.value          // reactive
//
// This file is the PURE half: the reactive state, the per-name handlers and
// the process-wide registry the platform worker looks a task up in. It has no
// `android.*` / `androidx.work` import, so it compiles under the stub-only
// kotlinc gate and its contract runs on a plain JVM
// (`PyreonBackgroundTasksTest.kt`). What schedules the work is injected as a
// [PyreonWorkScheduler]; on a device that is WorkManager
// (`PyreonBackgroundTasksAndroid.kt`), so a task survives the app leaving the
// foreground and is retried by the system.
//
// ## How a WorkManager run finds its handler
//
// A task's handler is a closure compiled from the shared source; it cannot be
// serialised into a WorkRequest. WorkManager instead records the task NAME,
// and the worker asks [PyreonBackgroundTaskRegistry] for the container that
// currently owns that name. A container registers a name when it schedules
// it and unregisters (by identity — never another container's entry) when
// its composable leaves. A run that finds no owner (the process was started
// by WorkManager and the scheduling screen is not mounted) reports "not run",
// and the worker asks WorkManager to retry it later: the documented limit of
// a closure-based vocabulary, never a silent success.

package com.pyreon.runtime

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf

/** What schedules a named task on the platform. Unique per name: a second enqueue REPLACES the first. */
public interface PyreonWorkScheduler {
    public fun enqueueOnce(name: String)
    public fun enqueuePeriodic(name: String, everyMinutes: Long)
    public fun cancel(name: String)
}

/**
 * Process-wide owners of task names: the worker's way back from a name to a
 * handler. Bounded by what is mounted: an entry is added by `schedule*` and
 * removed by `cancel`, by a one-off run, or by its container's `dispose()`.
 */
public object PyreonBackgroundTaskRegistry {
    private val owners: MutableMap<String, PyreonBackgroundTasks> = LinkedHashMap()

    @Synchronized
    internal fun claim(name: String, owner: PyreonBackgroundTasks) {
        owners[name] = owner
    }

    /** Remove `name` only while `owner` holds it — a newer owner's claim stays. */
    @Synchronized
    internal fun release(name: String, owner: PyreonBackgroundTasks) {
        if (owners[name] === owner) owners.remove(name)
    }

    @Synchronized
    internal fun releaseAll(owner: PyreonBackgroundTasks) {
        owners.entries.removeAll { it.value === owner }
    }

    /** The container that schedules `name` right now, or null. */
    @Synchronized
    public fun owner(name: String): PyreonBackgroundTasks? = owners[name]

    /** How many names are owned (tests: the registry must drain). */
    @Synchronized
    public fun size(): Int = owners.size
}

/** Reactive named-task container — the Compose half of `useBackgroundTasks`. */
public class PyreonBackgroundTasks(private val scheduler: PyreonWorkScheduler) {
    /** Completed task runs in this session. */
    public val runs: MutableState<Long> = mutableStateOf(0L)

    /** The name of the most recent completed run (`""` before any). */
    public val lastRun: MutableState<String> = mutableStateOf("")

    /** The names currently scheduled (a one-off leaves once it ran). */
    public val scheduled: MutableState<Set<String>> = mutableStateOf(emptySet())

    private val handlers: MutableMap<String, Pair<() -> Unit, Boolean>> = LinkedHashMap()

    /** Is [name] scheduled (and, for a one-off task, not yet run)? */
    public fun isScheduled(name: String): Boolean = scheduled.value.contains(name)

    /** Run [run] once, as soon as the platform allows. Replaces a task of the same name. */
    public fun schedule(name: String, run: () -> Unit) {
        own(name, run, periodic = false)
        scheduler.enqueueOnce(name)
    }

    /** Run [run] every [everyMinutes] (minimum 15). Replaces a task of the same name. */
    public fun schedulePeriodic(name: String, everyMinutes: Long, run: () -> Unit) {
        own(name, run, periodic = true)
        scheduler.enqueuePeriodic(name, maxOf(MINIMUM_PERIODIC_MINUTES, everyMinutes))
    }

    /** Unschedule [name]. A no-op when it is not scheduled. */
    public fun cancel(name: String) {
        if (handlers.remove(name) == null) return
        scheduled.value = scheduled.value - name
        PyreonBackgroundTaskRegistry.release(name, this)
        scheduler.cancel(name)
    }

    /**
     * Run the task [name] now — what the platform worker calls. Returns false
     * when this container has no handler for it (cancelled meanwhile). Must be
     * called on the thread that owns the Compose state (the main thread).
     */
    public fun runTask(name: String): Boolean {
        val (run, periodic) = handlers[name] ?: return false
        if (!periodic) {
            handlers.remove(name)
            scheduled.value = scheduled.value - name
            PyreonBackgroundTaskRegistry.release(name, this)
        }
        run()
        runs.value = runs.value + 1
        lastRun.value = name
        return true
    }

    /**
     * The composable left: stop answering for this container's names. The
     * scheduled WORK is deliberately not cancelled — surviving the screen is
     * what WorkManager is for; its next run waits for an owner.
     */
    public fun dispose() {
        PyreonBackgroundTaskRegistry.releaseAll(this)
    }

    private fun own(name: String, run: () -> Unit, periodic: Boolean) {
        handlers[name] = run to periodic
        scheduled.value = scheduled.value + name
        PyreonBackgroundTaskRegistry.claim(name, this)
    }

    public companion object {
        /** WorkManager's minimum periodic interval, applied on every target so the three agree. */
        public const val MINIMUM_PERIODIC_MINUTES: Long = 15
    }
}
