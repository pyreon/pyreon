// PyreonPromise must do what JavaScript's `Promise` does. The order of the lines is the contract: every list below is
// what the same program logs in a browser. The main thread is a queue that `drain` runs to its end.

package com.pyreon.runtime

import kotlinx.coroutines.MainQueue
import java.io.ByteArrayOutputStream
import java.io.PrintStream

private val log = ArrayList<String>()

private fun expect(label: String, vararg want: String, program: () -> Unit) {
    log.clear()
    program()
    MainQueue.run()
    check(log == want.toList()) { "$label should log ${want.toList()}, got=$log" }
}

private class Refused(message: String) : Exception(message)

private fun two(): PyreonPromise<Int> = pyreonPromise { log.add("work"); PyreonPromise.resolve(1).await(); log.add("done"); 2 }
private fun fails(): PyreonPromise<Int> = pyreonPromise { PyreonPromise.resolve(1).await(); throw Refused("no") }

fun main() {
    expect("the work starts at the call, and what follows an await runs after the caller", "work", "after the call", "done", "got 2") {
        pyreonAsyncScope.launch { log.add("got ${two().await()}") }
        log.add("after the call")
    }
    expect("a handler inside a handler starts at the call too", "outer", "inner", "outer again", "inner again") {
        pyreonAsyncScope.launch {
            log.add("outer")
            pyreonAsyncScope.launch { log.add("inner"); PyreonPromise.resolve(Unit).await(); log.add("inner again") }
            log.add("outer again")
        }
    }
    expect("an await of a settled promise goes on later", "one", "two", "three") {
        pyreonAsyncScope.launch { log.add("one"); PyreonPromise.resolve(1).await(); log.add("three") }
        log.add("two")
    }
    expect("an error reaches the catch with its message, then finally", "caught no", "finally", "after") {
        pyreonAsyncScope.launch {
            try { fails().await() } catch (e: Exception) { log.add("caught ${e.message}") } finally { log.add("finally") }
            log.add("after")
        }
    }
    expect("then, catch and finally", "work", "done", "4", "caught no", "-1", "finally", "passed 1") {
        two().then { it * 2 }.then { log.add("$it") }
        MainQueue.run()
        fails().catch { log.add("caught ${it.message}"); -1 }.then { log.add("$it") }
        MainQueue.run()
        PyreonPromise.resolve(1).finally { log.add("finally") }.then { log.add("passed $it") }
    }
    expect("then(done, failed) and a catch without a value", "failed no", "null") {
        fails().then({ log.add("done") }, { log.add("failed ${it.message}") })
        MainQueue.run()
        fails().caught { }.then { log.add("$it") }
    }
    expect("all and race", "[2, 3]", "3", "no", "[]") {
        PyreonPromise.all(listOf(PyreonPromise.resolve(1).then { PyreonPromise.resolve(1).await(); 2 }, PyreonPromise.resolve(3))).then { log.add("$it") }
        MainQueue.run()
        PyreonPromise.race(listOf(PyreonPromise<Int> { _, _ -> }, PyreonPromise.resolve(3))).then { log.add("$it") }
        MainQueue.run()
        PyreonPromise.all(listOf(PyreonPromise.resolve(1), fails())).then({ log.add("$it") }, { log.add("${it.message}") })
        MainQueue.run()
        PyreonPromise.all(emptyList<PyreonPromise<Int>>()).then { log.add("$it") }
    }
    expect("new Promise: the first call counts, and an error of its function rejects it", "1", "thrown") {
        PyreonPromise<Int> { resolve, reject -> resolve(1); resolve(2); reject(Refused("late")) }.then { log.add("$it") }
        MainQueue.run()
        PyreonPromise<Int> { _, _ -> throw Refused("thrown") }.then({ log.add("$it") }, { log.add("${it.message}") })
    }

    val printed = ByteArrayOutputStream()
    val err = System.err
    System.setErr(PrintStream(printed, true))
    expect("an error that nobody waits for is printed and ends nothing", "goes on") {
        fails()
        MainQueue.run()
        pyreonAsyncScope.launch { throw Refused("at the call") }
        val late = fails()
        pyreonAsyncScope.launch { try { late.await() } catch (_: Exception) { log.add("goes on") } }
    }
    System.setErr(err)
    val lines = printed.toString().lines().filter { it.isNotEmpty() }
    check(lines.size == 2 && lines.all { it.startsWith("[Pyreon] Unhandled error in an async handler: ") }) { "two errors are printed, got=$lines" }
    println("[PyreonPromiseTest] all smoke tests passed")
}
