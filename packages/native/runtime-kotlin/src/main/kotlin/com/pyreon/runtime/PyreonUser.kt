package com.pyreon.runtime

/**
 * The user who is signed in, for whatever ends with them.
 *
 * `auth.signOut()` says that they have left. What was started for them says here how it ends:
 *
 *     val settled = PyreonUser.untilSignOut { … }
 *     …
 *     settled()   // It ended by itself.
 */
public object PyreonUser {
    private var last = 0
    private val ends = LinkedHashMap<Int, () -> Unit>()
    private var count = 0

    /** Runs [end] when the user signs out, unless the returned function was called before. */
    public fun untilSignOut(end: () -> Unit): () -> Unit {
        val mine = synchronized(ends) {
            last += 1
            ends[last] = end
            last
        }

        return { synchronized(ends) { ends.remove(mine) } }
    }

    /** The user has signed out: ends what was started for them, the oldest first. Call it on the main thread. */
    public fun signedOut() {
        val all = synchronized(ends) { ends.values.toList().also { ends.clear(); count += 1 } }
        for (end in all) end()
    }

    /** How often a user has signed out. A value that was read before counts only while this is the same. */
    public val signOuts: Int get() = synchronized(ends) { count }

    /** How much is still running, for tests and diagnostics. */
    public val runningCount: Int get() = synchronized(ends) { ends.size }
}
