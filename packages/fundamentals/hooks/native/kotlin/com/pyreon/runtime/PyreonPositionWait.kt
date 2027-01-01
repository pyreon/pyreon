// PyreonPositionWait — the `timeout` of `useGeolocation`: how long a watch waits for its first position.
// Mirror of PyreonPositionWait.swift. The clock is injected, so the rules are tested without waiting.

package com.pyreon.runtime

internal class PyreonPositionWait(private val timeout: Double?, private val scheduler: PyreonScheduler?) {
    private var token: Int? = null
    private var waiting = false

    /** The watch starts and has no position yet. */
    fun begin() {
        end()
        waiting = true
    }

    /**
     * Count from now and call [expired] once [timeout] has passed. The time a person needs to answer the permission
     * prompt does not count, so this is called when the app may read the location.
     */
    fun run(expired: () -> Unit) {
        if (!waiting || token != null || scheduler == null || timeout == null || !timeout.isFinite()) return
        token = scheduler.schedule(timeout.coerceIn(0.0, LONGEST).toLong()) {
            if (waiting) {
                end()
                expired()
            }
        }
    }

    /** The permission is gone: stop counting. [run] starts again. */
    fun pause() {
        token?.let { scheduler?.cancel(it) }
        token = null
    }

    /** A position or an error arrived, or the watch ended. */
    fun end() {
        pause()
        waiting = false
    }

    private companion object {
        /** The longest wait a browser's timer takes, in milliseconds. */
        const val LONGEST = 2_147_483_647.0
    }
}
