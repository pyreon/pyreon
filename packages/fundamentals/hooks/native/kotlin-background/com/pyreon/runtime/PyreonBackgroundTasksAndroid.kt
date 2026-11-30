package com.pyreon.runtime

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The Android edge of `useBackgroundTasks()` (BG-1): WorkManager schedules the
 * work, so a task runs when the system allows — with the app in the
 * background, and again after a process restart — instead of only while a
 * screen is visible. Kept out of `PyreonBackgroundTasks.kt` so that file stays
 * free of `android.*` / `androidx.work` imports (stub gate + plain-JVM tests).
 *
 * Every task is UNIQUE work named [pyreonWorkName]`(name)`: scheduling a name again
 * replaces it (`ExistingWorkPolicy.REPLACE` / `ExistingPeriodicWorkPolicy.UPDATE`),
 * as the web hook replaces its timer. The request carries only the task name
 * ([PYREON_BACKGROUND_TASK_NAME]); [PyreonBackgroundWorker] maps it back to the
 * handler through [PyreonBackgroundTaskRegistry].
 *
 * An app needs nothing in its manifest: WorkManager's own manifest (merged from
 * the `androidx.work:work-runtime` dependency) declares its services and
 * initializer, and the worker class is constructed by its default factory.
 */
@Composable
public fun rememberPyreonBackgroundTasks(): PyreonBackgroundTasks {
    val context = LocalContext.current.applicationContext
    val tasks = remember { PyreonBackgroundTasks(PyreonWorkManagerScheduler(context)) }
    DisposableEffect(tasks) {
        onDispose { tasks.dispose() }
    }
    return tasks
}

/** The input-data key a Pyreon work request carries its task name under. */
public const val PYREON_BACKGROUND_TASK_NAME: String = "pyreon.background.task"

/** The unique-work name WorkManager files a Pyreon task under (`pyreon-bg:<name>`). */
public fun pyreonWorkName(name: String): String = "pyreon-bg:$name"

/** [PyreonWorkScheduler] over WorkManager. The instance is looked up per call, so a test's WorkManager wins. */
public class PyreonWorkManagerScheduler(private val context: Context) : PyreonWorkScheduler {
    private fun input(name: String): Data = Data.Builder().putString(PYREON_BACKGROUND_TASK_NAME, name).build()

    override fun enqueueOnce(name: String) {
        val request = OneTimeWorkRequest.Builder(PyreonBackgroundWorker::class.java).setInputData(input(name)).build()
        WorkManager.getInstance(context).enqueueUniqueWork(pyreonWorkName(name), ExistingWorkPolicy.REPLACE, request)
    }

    override fun enqueuePeriodic(name: String, everyMinutes: Long) {
        val request = PeriodicWorkRequest.Builder(PyreonBackgroundWorker::class.java, everyMinutes, TimeUnit.MINUTES)
            .setInputData(input(name))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(pyreonWorkName(name), ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    override fun cancel(name: String) {
        WorkManager.getInstance(context).cancelUniqueWork(pyreonWorkName(name))
    }
}

/**
 * Runs one Pyreon task for WorkManager. The handler writes Compose state, so
 * it runs on the main thread: inline when WorkManager already called on it (a
 * synchronous test executor), else posted there and awaited.
 *
 * Outcomes: the handler ran → `success`; nobody owns the name (the scheduling
 * screen is not mounted in this process) → `retry` (WorkManager backs off and
 * runs it again) for the first [MAX_UNOWNED_ATTEMPTS] attempts, then
 * `failure`; the handler threw → `failure`.
 */
public class PyreonBackgroundWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val name = inputData.getString(PYREON_BACKGROUND_TASK_NAME) ?: return Result.failure()
        var ran = false
        var error: Throwable? = null
        val runOnMain = {
            try {
                ran = PyreonBackgroundTaskRegistry.owner(name)?.runTask(name) == true
            } catch (t: Throwable) {
                error = t
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runOnMain()
        } else {
            val done = CountDownLatch(1)
            Handler(Looper.getMainLooper()).post {
                runOnMain()
                done.countDown()
            }
            if (!done.await(MAIN_THREAD_TIMEOUT_SECONDS, TimeUnit.SECONDS)) return Result.retry()
        }
        return when {
            error != null -> Result.failure()
            ran -> Result.success()
            runAttemptCount < MAX_UNOWNED_ATTEMPTS -> Result.retry()
            else -> Result.failure()
        }
    }

    public companion object {
        /** Retries while no mounted screen owns the task, before WorkManager gives up on the run. */
        public const val MAX_UNOWNED_ATTEMPTS: Int = 5
        private const val MAIN_THREAD_TIMEOUT_SECONDS: Long = 30
    }
}
