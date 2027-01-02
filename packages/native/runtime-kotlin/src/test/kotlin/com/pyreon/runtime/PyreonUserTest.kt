// Smoke tests for PyreonUser: what ends when the user signs out.
package com.pyreon.runtime

fun testUserEndsWhatIsRunningInOrder() {
    val log = ArrayList<String>()
    val before = PyreonUser.signOuts
    val first = PyreonUser.untilSignOut { log.add("first") }
    PyreonUser.untilSignOut { log.add("second") }
    PyreonUser.untilSignOut { log.add("third") }
    first()
    check(PyreonUser.runningCount == 2) { "what ended by itself is let go of" }
    PyreonUser.signedOut()
    check(log == listOf("second", "third")) { "the oldest first, and only what still runs: $log" }
    check(PyreonUser.runningCount == 0) { "nothing is held after a sign-out" }
    PyreonUser.signedOut()
    check(log.size == 2) { "each ends once: $log" }
    check(PyreonUser.signOuts == before + 2) { "every sign-out counts" }
}

fun testUserStartsAnewInsideAnEnd() {
    var ended = 0
    PyreonUser.untilSignOut { PyreonUser.untilSignOut { ended++ } }
    PyreonUser.signedOut()
    check(ended == 0 && PyreonUser.runningCount == 1) { "what an end starts goes on until the next sign-out" }
    PyreonUser.signedOut()
    check(ended == 1) { "and ends then" }
}

fun main() {
    testUserEndsWhatIsRunningInOrder()
    testUserStartsAnewInsideAnEnd()
    println("[PyreonUserTest] all smoke tests passed")
}
