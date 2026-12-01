// BackgroundTasksInstrumentedTest — named deferred work run by WorkManager on
// Android (BG-1). The iOS twin is BackgroundTasksUITests.swift; the page is
// src/BackgroundPage.tsx.
//
// WorkManager's own test harness (androidx.work.testing) replaces the app's
// WorkManager with a synchronous one BEFORE the activity launches (rule order
// 0), so the work the page enqueues is real WorkManager work whose run the test
// controls with the TestDriver. Each test checks two independent records:
//   - the page's counters, which only the handler changes;
//   - WorkManager's record of the unique work (`pyreonWorkName(name)`), which
//     only exists if the runtime enqueued it. A runtime that called the handler
//     directly would pass the first and fail the second, by name.

package com.pyreon

import android.net.Uri
import android.util.Log
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.Configuration
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import com.pyreon.router.PyreonDeepLink
import com.pyreon.runtime.pyreonWorkName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BackgroundTasksInstrumentedTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @get:Rule(order = 0)
    val testWorkManager =
        object : ExternalResource() {
            override fun before() {
                val config = Configuration.Builder()
                    .setMinimumLoggingLevel(Log.DEBUG)
                    .setExecutor(SynchronousExecutor())
                    .build()
                WorkManagerTestInitHelper.initializeTestWorkManager(context, config)
            }
        }

    @get:Rule(order = 1)
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Before
    fun openBackgroundPage() {
        composeRule.waitUntil(timeoutMillis = 30_000) {
            composeRule.onAllNodesWithTag("home-page").fetchSemanticsNodes().isNotEmpty()
        }
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            PyreonDeepLink.receive(Uri.parse("pyreondemo://background"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("background-page").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun text(tag: String): String =
        composeRule.onNodeWithTag(tag).fetchSemanticsNode()
            .config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun page(): String =
        listOf("bg-runs", "bg-last", "bg-synced", "bg-sync-state", "bg-refresh-state").joinToString(" | ") { text(it) }

    private fun work(name: String): List<WorkInfo> =
        WorkManager.getInstance(context).getWorkInfosForUniqueWork(pyreonWorkName(name)).get()

    private fun describeWork(name: String): String =
        work(name).joinToString { "${it.id} ${it.state} attempts=${it.runAttemptCount}" }.ifEmpty { "no work recorded" }

    private fun waitFor(what: String, timeoutMillis: Long = 15_000, condition: () -> Boolean) {
        try {
            composeRule.waitUntil(timeoutMillis = timeoutMillis) { condition() }
        } catch (e: Throwable) {
            throw AssertionError("timed out waiting for $what — page: ${page()}", e)
        }
    }

    @Test
    fun aOneOffTaskIsRunByWorkManager() {
        assertEquals("the page did not start clean", "Runs: 0 | Last: none | Synced: 0 | Sync: idle | Refresh: idle", page())
        composeRule.onNodeWithTag("bg-schedule").performClick()
        waitFor("WorkManager to record the unique work ${pyreonWorkName("sync")}") {
            work("sync").isNotEmpty()
        }

        val enqueued = work("sync")
        assertEquals("schedule('sync') left no unique WorkManager work named ${pyreonWorkName("sync")}", 1, enqueued.size)
        // The synchronous test WorkManager runs unconstrained, undelayed work at enqueue time; if this version does
        // not, release it through the driver (both are WorkManager running the worker).
        if (enqueued[0].state == WorkInfo.State.ENQUEUED) {
            val driver = WorkManagerTestInitHelper.getTestDriver(context)!!
            driver.setAllConstraintsMet(enqueued[0].id)
            driver.setInitialDelayMet(enqueued[0].id)
        }

        waitFor("the one-off handler to run") { text("bg-synced") == "Synced: 1" }
        assertEquals("Runs: 1", text("bg-runs"))
        assertEquals("Last: sync", text("bg-last"))
        assertEquals("a one-off task is no longer scheduled after it ran", "Sync: idle", text("bg-sync-state"))
        val done = work("sync")
        assertEquals(
            "WorkManager does not record the run as SUCCEEDED (${describeWork("sync")})",
            listOf(WorkInfo.State.SUCCEEDED),
            done.map { it.state },
        )
    }

    @Test
    fun aPeriodicTaskRunsEachPeriodUntilCancelled() {
        composeRule.onNodeWithTag("bg-periodic").performClick()
        waitFor("the periodic task to be scheduled") { text("bg-refresh-state") == "Refresh: scheduled" }

        val periodic = work("refresh")
        assertEquals("schedulePeriodic('refresh') left no unique WorkManager work (${describeWork("refresh")})", 1, periodic.size)
        assertTrue(
            "the refresh work is not periodic WorkManager work: ${periodic[0]}",
            periodic[0].periodicityInfo != null,
        )
        assertEquals(
            "the interval was not clamped to WorkManager's 15-minute floor",
            15L * 60_000L,
            periodic[0].periodicityInfo!!.repeatIntervalMillis,
        )

        val before = text("bg-runs").removePrefix("Runs: ").toLong()
        WorkManagerTestInitHelper.getTestDriver(context)!!.setPeriodDelayMet(periodic[0].id)
        waitFor("a periodic run after the period elapsed") { text("bg-runs").removePrefix("Runs: ").toLong() > before }
        assertEquals("Last: refresh", text("bg-last"))
        val synced = text("bg-synced").removePrefix("Synced: ").toLong()
        assertTrue("the periodic handler did not run (Synced: $synced)", synced >= 10 && synced % 10 == 0L)
        assertEquals(
            "a periodic task must stay ENQUEUED for its next period (${describeWork("refresh")})",
            WorkInfo.State.ENQUEUED,
            work("refresh").single().state,
        )

        composeRule.onNodeWithTag("bg-cancel").performClick()
        waitFor("the cancel to land") { text("bg-refresh-state") == "Refresh: idle" }
        assertEquals(
            "cancel('refresh') did not cancel the WorkManager work (${describeWork("refresh")})",
            WorkInfo.State.CANCELLED,
            work("refresh").single().state,
        )
    }
}
