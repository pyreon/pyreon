// The release crash lane's two hooks into this app (CRA-5). Both are inert
// unless the launch intent carries their extra, and both exist in the RELEASE
// build on purpose: the lane proves that a crash in the R8-minified artifact a
// user installs is captured by useCrashReporter() and symbolicates back to
// source names with `pyreon-native symbolicate`
// (examples/native-todomvc/scripts/release-crash-android.sh).
//
//   pyreonReleaseCrashProof   — once the crash reporter has installed its
//                               uncaught-exception handler, throw on the main
//                               thread from THIS file's code, which R8 renames.
//   pyreonExportCrashReport   — copy the reporter's persisted store to the app's
//                               external media dir, where `adb pull` can read it
//                               (a release build is not debuggable, so `run-as`
//                               cannot), then finish.
//
// These are example-app test hooks. A shipping app forwards reports with
// setCrashTransport instead and has neither.

package com.pyreon

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.io.File

object ReleaseCrashLane {
    const val CRASH_EXTRA = "pyreonReleaseCrashProof"
    const val EXPORT_EXTRA = "pyreonExportCrashReport"
    private const val TAG = "PyreonReleaseCrashLane"

    /** Returns true when the activity was launched only to export the report (it is finishing). */
    fun beforeContent(activity: Activity): Boolean {
        if (!activity.intent.getBooleanExtra(EXPORT_EXTRA, false)) return false
        exportReport(activity)
        activity.finish()
        return true
    }

    /** Call right before `setContent`: the handler in place now is the one the reporter will replace. */
    fun armIfRequested(activity: Activity) {
        if (!activity.intent.getBooleanExtra(CRASH_EXTRA, false)) return
        val before = Thread.getDefaultUncaughtExceptionHandler()
        val main = Handler(Looper.getMainLooper())
        val deadline = System.currentTimeMillis() + 20_000
        lateinit var poll: Runnable
        poll = Runnable {
            val installed = Thread.getDefaultUncaughtExceptionHandler() !== before
            if (installed || System.currentTimeMillis() > deadline) {
                throwForTheReleaseCrashLane(installed)
            } else {
                main.postDelayed(poll, 100)
            }
        }
        main.postDelayed(poll, 100)
    }

    private fun throwForTheReleaseCrashLane(reporterInstalled: Boolean): Nothing {
        throw IllegalStateException(
            if (reporterInstalled) {
                "PyreonReleaseCrashProof: thrown on purpose by the release crash lane"
            } else {
                "PyreonReleaseCrashProof: the crash reporter never installed its handler"
            },
        )
    }

    private fun exportReport(activity: Activity) {
        val store = File(activity.filesDir, "pyreon-crash/storage.json")
        val outDir = activity.externalMediaDirs.firstOrNull()
        if (outDir == null) {
            Log.e(TAG, "no external media dir to export to")
            return
        }
        outDir.mkdirs()
        val out = File(outDir, "pyreon-crash-storage.json")
        if (store.exists()) {
            store.copyTo(out, overwrite = true)
            Log.i(TAG, "exported ${store.length()} bytes to ${out.path}")
        } else {
            out.writeText("{}")
            Log.e(TAG, "no persisted crash store at ${store.path}")
        }
    }
}
