// A kept value is one box behind a `var … by …`: what a function changes is there for the next one.

package com.pyreon.runtime

fun main() {
    val runsBox = PyreonKept(0L)
    var runs by runsBox
    fun run() {
        runs += 1L
    }
    run()
    run()
    check(runs == 2L) { "two runs should leave 2, got=$runs" }
    val again by runsBox
    check(again == 2L) { "a second look at the box should give the same value, got=$again" }

    var last by PyreonKept<String?>(null)
    check(last == null) { "a null start should stay null, got=$last" }
    last = "a"
    check(last == "a") { "the new value should be there, got=$last" }
    println("[PyreonKeptTest] all smoke tests passed")
}
