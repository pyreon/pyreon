// PyreonWebChromeAndroid — the browser chrome a page hosted in PyreonWebView
// relies on (#3982). Mirror of the iOS host's WKUIDelegate.
//
// An Android WebView with no WebChromeClient silently does nothing for:
//   - `<input type="file">`   — `onShowFileChooser` is never answered, so no
//                               picker opens (and an unanswered callback leaves
//                               the input dead until the view is recreated);
//   - `navigator.geolocation` — `onGeolocationPermissionsShowPrompt` is never
//                               answered, so the request fails or hangs;
//   - `alert` / `confirm` / `prompt` — no UI; `confirm()` returns false;
//   - `getUserMedia`          — `onPermissionRequest` is denied;
//   - fullscreen video        — `onShowCustomView` is ignored.
//
// What each one does here, and why:
//
// FILE INPUT. The page's `accept` / `multiple` / `capture` go through
// `pyreonFileChooserPlan` (PyreonWebChromePolicy.kt, unit-tested). The picker is
// the Storage Access Framework (`ACTION_OPEN_DOCUMENT`), which takes SEVERAL MIME
// types at once, unlike `GetContent`. `capture` opens the camera when every
// accepted type is image (or video); the camera writes into a `FileProvider`
// URI, so the app must declare the provider (`${applicationId}.pyreon.fileprovider`
// — the create-multiplatform scaffold does). Without it, or with no camera app,
// the page gets the picker instead, which is what Chrome does too. If the app
// declares CAMERA, the platform refuses `ACTION_IMAGE_CAPTURE` until it is
// granted, so it is requested first.
//
// PERMISSIONS (location, camera, microphone). A hosted page is a website. Like
// a browser, the host asks the USER per origin ("example.com wants to use your
// location") before handing over a capability the APP may already hold for its
// own features — the app having location permission must not silently mean
// every page it hosts has it too. WebKit does the same on iOS. After consent,
// the runtime permission is requested if it has not been granted; a permission
// the app does not DECLARE in AndroidManifest.xml is never requested (the
// system would refuse it) and is logged instead, naming the entry to add.
//
// JS DIALOGS are AlertDialogs titled with the page's host, as on iOS.
//
// WINDOWS. `window.open` and `target="_blank"` hand an http(s) / mailto / tel /
// sms URL to the SYSTEM rather than replacing the hosted page — the same policy
// as the iOS host (`pyreonMayOpenExternally`). Only a user gesture can open one.
//
// DOWNLOADS (#4828). `systemDownload` hands an http(s) URL to the system
// DownloadManager (redirects followed here first, so the page's cookies reach
// only its own origin); `saveDownloadFile` offers a page download's cache file to
// the system "save as" picker. See "Downloads" in PyreonWebView.kt.
//
// CONSOLE. Not overridden: the default WebChromeClient already logs a page's
// `console.*` to logcat (tag `chromium`, `[INFO:CONSOLE(n)]`), which is where an
// Android developer looks. Overriding `onConsoleMessage` would only move it.
//
// Every WebView callback here is answered EXACTLY once — on success, denial,
// dismissal, and when the view is released while one is pending.

package com.pyreon.runtime

import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File

private const val TAG = "PyreonWebView"

/** The FileProvider authority a `capture` file input writes through. */
internal fun pyreonWebViewFileProviderAuthority(context: Context): String =
    "${context.packageName}.pyreon.fileprovider"

/**
 * One hosted page's chrome state. Created per PyreonWebView (it holds that
 * view's pending callbacks), with the Activity Result launchers registered at
 * composition — the only place the Activity Result API allows it.
 */
internal class PyreonWebChrome(private val context: Context) {
    var fileLauncher: ActivityResultLauncher<Intent>? = null
    var permissionLauncher: ActivityResultLauncher<Array<String>>? = null
    var saveLauncher: ActivityResultLauncher<Intent>? = null

    /** The download the "save as" picker is open for: its cache file and what to run when it is settled. */
    private var pendingSave: Triple<PyreonWebViewDownload, File, (PyreonDownloadProblem?) -> Unit>? = null

    private val files = PyreonOnceSlot<Array<Uri>>()
    /** The camera's output, while a capture is in flight (deleted if cancelled). */
    private var captureFile: File? = null
    private var captureUri: Uri? = null

    val permissions: PyreonPermissionQueue = PyreonPermissionQueue { perms ->
        val launcher = permissionLauncher
        if (launcher == null) {
            deliverPermissions(perms.associateWith { false })
        } else {
            try {
                launcher.launch(perms.toTypedArray())
            } catch (e: IllegalStateException) {
                deliverPermissions(perms.associateWith { false })
            }
        }
    }

    private var openDialog: AlertDialog? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    fun deliverPermissions(result: Map<String, Boolean>) {
        permissions.deliver(result)
    }

    // ---- permissions ---------------------------------------------------------

    private val declared: Set<String> by lazy {
        try {
            @Suppress("DEPRECATION")
            context.packageManager
                .getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
                .requestedPermissions?.toSet() ?: emptySet()
        } catch (e: PackageManager.NameNotFoundException) {
            emptySet()
        }
    }

    private fun granted(permission: String): Boolean =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /**
     * Ask for the declared subset of [wanted] that is not yet granted, then
     * report every one of [wanted] that ends up granted.
     */
    private fun ensure(wanted: List<String>, onResult: (Set<String>) -> Unit) {
        val usable = wanted.filter { it in declared }
        val missing = usable.filterNot(::granted)
        permissions.request(missing) { newlyGranted ->
            onResult(usable.filter { granted(it) || it in newlyGranted }.toSet())
        }
    }

    private fun warnUndeclared(feature: String, entries: List<String>) {
        Log.w(
            TAG,
            "[Pyreon] <WebView>: a hosted page asked for $feature, but AndroidManifest.xml declares none of " +
                entries.joinToString() + " — add <uses-permission android:name=\"${entries.first()}\" /> " +
                "to let it ask. Denied.",
        )
    }

    /** "<host> wants to use <what>." — Allow / Don't allow, answered once. */
    private fun consent(origin: String?, what: String, onAnswer: (Boolean) -> Unit) {
        val activity = context.findActivity()
        if (activity == null || activity.isFinishing) {
            onAnswer(false)
            return
        }
        dismissDialog()
        var answered = false
        val answer = { ok: Boolean -> if (!answered) { answered = true; onAnswer(ok) } }
        val host = pyreonOriginHost(origin) ?: "This page"
        openDialog = AlertDialog.Builder(activity)
            .setMessage("$host wants to use $what.")
            .setPositiveButton("Allow") { _, _ -> answer(true) }
            .setNegativeButton("Don't allow") { _, _ -> answer(false) }
            .setOnCancelListener { answer(false) }
            .setOnDismissListener { answer(false) }
            .show()
    }

    fun geolocation(origin: String, callback: GeolocationPermissions.Callback) {
        if (PYREON_LOCATION_PERMISSIONS.none { it in declared }) {
            warnUndeclared("the device location", PYREON_LOCATION_PERMISSIONS)
            callback.invoke(origin, false, false)
            return
        }
        consent(origin, "your location") { allowed ->
            if (!allowed) {
                callback.invoke(origin, false, false)
            } else {
                ensure(PYREON_LOCATION_PERMISSIONS) { g -> callback.invoke(origin, g.isNotEmpty(), false) }
            }
        }
    }

    fun hideGeolocationPrompt() = dismissDialog()

    fun mediaPermission(request: PermissionRequest) {
        val resources = request.resources.toList()
        val needed = resources.mapNotNull(::pyreonPermissionForResource).distinct()
        if (needed.isEmpty()) {
            request.deny()
            return
        }
        if (needed.none { it in declared }) {
            warnUndeclared(pyreonDescribeResources(resources), needed)
            request.deny()
            return
        }
        consent(request.origin?.toString(), pyreonDescribeResources(resources)) { allowed ->
            if (!allowed) {
                request.deny()
            } else {
                ensure(needed) { g ->
                    val grant = pyreonGrantableResources(resources, g)
                    if (grant.isEmpty()) request.deny() else request.grant(grant.toTypedArray())
                }
            }
        }
    }

    // ---- file input ----------------------------------------------------------

    fun showFileChooser(
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams,
    ): Boolean {
        if (fileLauncher == null) {
            // No ActivityResultRegistryOwner (a host that is not a
            // ComponentActivity): returning false lets WebView treat the
            // request as unhandled, and the callback must then NOT be used.
            Log.w(TAG, "[Pyreon] <WebView>: file input needs a ComponentActivity host; the picker is unavailable.")
            return false
        }
        files.hold { uris -> callback.onReceiveValue(uris) }
        val plan = pyreonFileChooserPlan(
            params.acceptTypes?.toList() ?: emptyList(),
            params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE,
            params.isCaptureEnabled,
        ) { ext -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) }
        val capture = plan.capture
        if (capture != null && PYREON_PERMISSION_CAMERA in declared && !granted(PYREON_PERMISSION_CAMERA)) {
            // Declaring CAMERA makes ACTION_IMAGE_CAPTURE require it.
            ensure(listOf(PYREON_PERMISSION_CAMERA)) { g ->
                if (PYREON_PERMISSION_CAMERA in g) launchCaptureOrPicker(plan, capture) else launchPicker(plan)
            }
        } else if (capture != null) {
            launchCaptureOrPicker(plan, capture)
        } else {
            launchPicker(plan)
        }
        return true
    }

    private fun launchPicker(plan: PyreonFileChooserPlan) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = plan.mimeTypes.singleOrNull() ?: "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, plan.mimeTypes.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, plan.multiple)
        }
        launch(intent)
    }

    private fun launchCaptureOrPicker(plan: PyreonFileChooserPlan, kind: PyreonCaptureKind) {
        val authority = pyreonWebViewFileProviderAuthority(context)
        if (context.packageManager.resolveContentProvider(authority, 0) == null) {
            Log.w(
                TAG,
                "[Pyreon] <WebView>: a capture file input needs the FileProvider \"$authority\" declared in " +
                    "AndroidManifest.xml (the create-multiplatform scaffold declares it); showing the picker instead.",
            )
            launchPicker(plan)
            return
        }
        val dir = File(context.cacheDir, "pyreon-webview").apply { mkdirs() }
        val file = File(dir, "capture-${System.currentTimeMillis()}" + if (kind == PyreonCaptureKind.IMAGE) ".jpg" else ".mp4")
        val uri = FileProvider.getUriForFile(context, authority, file)
        val intent = Intent(
            if (kind == PyreonCaptureKind.IMAGE) MediaStore.ACTION_IMAGE_CAPTURE else MediaStore.ACTION_VIDEO_CAPTURE,
        ).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        captureFile = file
        captureUri = uri
        launch(intent, onMissing = { clearCapture(deleteFile = true); launchPicker(plan) })
    }

    /** Launch [intent]; returns false (after [onMissing]) when nothing can handle it. */
    private fun launch(intent: Intent, onMissing: () -> Unit = { files.cancel() }): Boolean {
        return try {
            fileLauncher!!.launch(intent)
            true
        } catch (e: ActivityNotFoundException) {
            onMissing()
            false
        }
    }

    fun onFileResult(resultCode: Int, data: Intent?) {
        val uri = captureUri
        if (uri != null) {
            val ok = resultCode == Activity.RESULT_OK && (captureFile?.length() ?: 0L) > 0L
            clearCapture(deleteFile = !ok)
            files.deliver(if (ok) arrayOf(uri) else null)
            return
        }
        if (resultCode != Activity.RESULT_OK || data == null) {
            files.cancel()
            return
        }
        val clip = data.clipData
        val uris = if (clip != null) {
            Array(clip.itemCount) { clip.getItemAt(it).uri }
        } else {
            data.data?.let { arrayOf(it) }
        }
        files.deliver(uris)
    }

    private fun clearCapture(deleteFile: Boolean) {
        if (deleteFile) captureFile?.delete()
        captureFile = null
        captureUri = null
    }

    // ---- JS dialogs ----------------------------------------------------------

    enum class DialogKind { ALERT, CONFIRM, PROMPT }

    /**
     * An `alert` / `confirm` / `prompt`. Returns false (WebView's default: no
     * UI) only when there is no Activity to show it on. Dismissing an alert
     * acknowledges it; dismissing a confirm / prompt is Cancel.
     */
    fun jsDialog(kind: DialogKind, url: String?, message: String?, defaultValue: String?, result: JsResult): Boolean {
        val activity = context.findActivity() ?: return false
        if (activity.isFinishing) return false
        dismissDialog()
        var answered = false
        val field = if (kind == DialogKind.PROMPT) EditText(activity).apply { setText(defaultValue ?: "") } else null
        val ok = {
            if (!answered) {
                answered = true
                if (result is JsPromptResult) result.confirm(field?.text?.toString() ?: "") else result.confirm()
            }
        }
        val cancel = {
            if (!answered) {
                answered = true
                result.cancel()
            }
        }
        val builder = AlertDialog.Builder(activity).setMessage(message ?: "")
        pyreonOriginHost(url)?.let { builder.setTitle(it) }
        if (field != null) builder.setView(field)
        builder.setPositiveButton(android.R.string.ok) { _, _ -> ok() }
        if (kind != DialogKind.ALERT) builder.setNegativeButton(android.R.string.cancel) { _, _ -> cancel() }
        val dismissed = { if (kind == DialogKind.ALERT) ok() else cancel() }
        builder.setOnCancelListener { dismissed() }
        builder.setOnDismissListener { dismissed() }
        openDialog = builder.show()
        return true
    }

    private fun dismissDialog() {
        val d = openDialog ?: return
        openDialog = null
        if (d.isShowing) d.dismiss()
    }

    // ---- windows -------------------------------------------------------------

    /** The throwaway view of the last `window.open` (see [openWindow]); at most one. */
    private var sink: WebView? = null

    fun openWindow(view: WebView, isUserGesture: Boolean, resultMsg: Message): Boolean {
        if (!isUserGesture) return false
        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
        dropSink(unused = "a newer window.open() replaced it")
        // A throwaway view only to learn the URL the page is opening — WebView
        // does not pass it to onCreateWindow. It is never attached or shown,
        // and it is destroyed once the URL is known, when a newer `window.open`
        // replaces it, when the renderer dies, and with the host. There is no
        // timeout: `w = window.open(''); await slowFetch(); w.location = url`
        // must still open, however slow the fetch, and a view that has loaded
        // no page holds no document and does no renderer work. At most one per
        // host, released with it, so nothing outlives the host. Its client is a
        // PyreonWebViewClientBase: it shares the host's renderer, and a view
        // that did not handle that renderer's death would kill the app.
        var handled = false
        lateinit var created: WebView
        val handle = { url: String? ->
            if (!handled && url != null && url != "about:blank") {
                handled = true
                openExternally(url)
                // Not from inside its own callback. `View.post` on a view that is
                // never attached would wait for an attach that never comes.
                pyreonWebViewMainHandler.post { dropSink(only = created) }
            }
        }
        created = pyreonNewWebView(view.context, object : PyreonWebViewClientBase() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                handle(request.url.toString())
                return true
            }

            override fun onPageStarted(v: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                handle(url)
                v.stopLoading()
            }

            override fun rendererGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail) {
                dropSink(only = view, unused = "the renderer process is gone")
            }
        })
        sink = created
        sinkHandled = { handled }
        transport.webView = created
        resultMsg.sendToTarget()
        return true
    }

    private var sinkHandled: () -> Boolean = { true }

    /**
     * Destroy the open sink (only if it is [only], when given); a no-op when
     * there is none. A sink whose page never named a URL is reported, with
     * [unused] saying why it is going away.
     */
    private fun dropSink(only: WebView? = null, unused: String? = null) {
        val s = sink ?: return
        if (only != null && only !== s) return
        sink = null
        if (unused != null && !sinkHandled()) {
            Log.w(TAG, "[Pyreon] <WebView>: a window.open() whose page never named a URL was discarded: $unused. A URL it names later is not opened.")
        }
        s.destroy()
    }

    // Also the main-frame off-origin link hand-off (PyreonWebView.kt).
    fun openExternally(url: String) {
        if (!pyreonMayOpenExternally(url)) {
            Log.w(TAG, "[Pyreon] <WebView>: refused to open \"$url\" outside the view (only http(s)/mailto/tel/sms are handed to the system).")
            return
        }
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        if (context.findActivity() == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (e: RuntimeException) {
            // No app opens it (ActivityNotFoundException), or the one that does may not be started from here
            // (SecurityException).
            Log.w(TAG, "[Pyreon] <WebView>: \"$url\" could not be opened: $e")
        }
    }

    // ---- downloads -----------------------------------------------------------

    /**
     * The downloads this host queued with DownloadManager and has not heard the
     * end of, each with what to run when it ends. Lives as long as the host
     * COMPOSABLE, not one WebView: [release] (a renderer swap replaces the view)
     * leaves it alone, and only [dispose] (the composable leaves) ends it.
     */
    private val queuedDownloads = PyreonQueuedDownloads<(PyreonDownloadProblem?) -> Unit>()
    /**
     * Hears `ACTION_DOWNLOAD_COMPLETE` while [queuedDownloads] is non-empty
     * (leak class D: one receiver per host at most, registered by the first
     * queued download, unregistered when the last one ends and by [dispose];
     * nothing registers after [dispose]). Registered on the APPLICATION context,
     * so it never holds a destroyed Activity. EXPORTED because the broadcast
     * comes from the system's download provider, another app; a forged
     * broadcast is harmless, since only an id this host queued is acted on and
     * its outcome is read back from DownloadManager itself. No permission.
     */
    private var downloadCompleteReceiver: BroadcastReceiver? = null
    private val appContext: Context get() = context.applicationContext ?: context

    private fun watchQueuedDownload(manager: DownloadManager, id: Long, finished: (PyreonDownloadProblem?) -> Unit) {
        if (!queuedDownloads.add(id, finished) || downloadCompleteReceiver != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                val done = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
                val (callback, none) = queuedDownloads.take(done)
                if (callback == null) return
                if (none) stopWatchingDownloads()
                // The provider query (a ContentResolver read) off the main thread,
                // like every other blocking step in this file; the answer is
                // posted back. A row that no longer exists was cancelled by the
                // user (the notification's Cancel): their choice, not a failure.
                Thread {
                    val outcome = try {
                        manager.query(DownloadManager.Query().setFilterById(done))?.use { row ->
                            if (!row.moveToFirst()) {
                                null
                            } else {
                                pyreonDownloadManagerOutcome(
                                    row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)),
                                    row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)),
                                )
                            }
                        }
                    } catch (e: RuntimeException) {
                        PYREON_DOWNLOAD_FAILED_FETCH to "its outcome could not be read from DownloadManager: ${e.message}"
                    }
                    pyreonWebViewMainHandler.post {
                        if (!queuedDownloads.disposed) callback(outcome?.let { PyreonDownloadProblem(it.first, it.second) })
                    }
                }.start()
            }
        }
        ContextCompat.registerReceiver(
            appContext,
            receiver,
            IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED,
        )
        downloadCompleteReceiver = receiver
    }

    private fun stopWatchingDownloads() {
        val receiver = downloadCompleteReceiver ?: return
        downloadCompleteReceiver = null
        try {
            appContext.unregisterReceiver(receiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered.
        }
    }

    /**
     * The host composable left (not a renderer swap): stop hearing of the
     * downloads it queued, which continue in the system with their own
     * notification. Called from the host's `DisposableEffect`.
     */
    fun dispose() {
        queuedDownloads.dispose()
        stopWatchingDownloads()
    }

    /**
     * An http(s) download: the system DownloadManager fetches it, with a
     * notification. [queued] runs on the main thread with null once it is
     * queued, or why it could not be; [finished] runs when a queued download
     * ends, with null when it completed (or the user cancelled it) and why it
     * failed otherwise. It survives a renderer swap ([release]) and stops with [dispose].
     */
    fun systemDownload(
        download: PyreonWebViewDownload,
        userAgent: String?,
        allowedOrigin: String?,
        queued: (PyreonDownloadProblem?) -> Unit,
        finished: (PyreonDownloadProblem?) -> Unit,
    ) {
        val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
        if (manager == null) {
            queued(PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, "this device has no DownloadManager"))
            return
        }
        val mime = download.mimeType.ifEmpty {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(download.filename.substringAfterLast('.', "").lowercase()).orEmpty()
        }
        val publicDir = pyreonDownloadToPublicDir(
            Build.VERSION.SDK_INT,
            granted(android.Manifest.permission.WRITE_EXTERNAL_STORAGE),
        )
        // Network (the redirect walk) off the main thread.
        Thread {
            val target = pyreonResolveDownloadRedirects(download.url, allowedOrigin, userAgent)
            fun request(toPublicDir: Boolean) = DownloadManager.Request(Uri.parse(target)).apply {
                if (mime.isNotEmpty()) setMimeType(mime)
                // The page's session, for its own origin only.
                if (pyreonDownloadCookieAllowed(target, allowedOrigin)) {
                    CookieManager.getInstance().getCookie(target)?.let { addRequestHeader("Cookie", it) }
                }
                if (!userAgent.isNullOrEmpty()) addRequestHeader("User-Agent", userAgent)
                setTitle(download.filename)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                if (toPublicDir) {
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, download.filename)
                } else {
                    setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, download.filename)
                }
            }
            var id = -1L
            val failure: String? = try {
                id = manager.enqueue(request(publicDir))
                null
            } catch (e: RuntimeException) {
                // SecurityException / IllegalStateException: the public folder was refused.
                if (publicDir) {
                    try {
                        id = manager.enqueue(request(false))
                        null
                    } catch (e2: RuntimeException) {
                        "DownloadManager refused it: ${e2.message}"
                    }
                } else {
                    "DownloadManager refused it: ${e.message}"
                }
            }
            val queuedId = id
            pyreonWebViewMainHandler.post {
                if (failure != null) {
                    queued(PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, failure))
                    return@post
                }
                // Watched before `queued` runs: the end cannot be missed.
                watchQueuedDownload(manager, queuedId, finished)
                queued(null)
            }
        }.start()
    }

    /**
     * A page download's cache [file]: the user picks where it goes
     * (`ACTION_CREATE_DOCUMENT`). [done] runs once it is settled, with null
     * when it was saved or the user cancelled the picker, or why it could not
     * be saved; the cache file is deleted then.
     */
    fun saveDownloadFile(download: PyreonWebViewDownload, file: File, done: (PyreonDownloadProblem?) -> Unit) {
        val launcher = saveLauncher
        if (launcher == null) {
            file.delete()
            done(PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, "saving it needs a ComponentActivity host for the \"save as\" picker"))
            return
        }
        // The download rule allows one at a time, so this is defensive.
        settleSave()
        pendingSave = Triple(download, file, done)
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = download.mimeType.ifEmpty { "application/octet-stream" }
            putExtra(Intent.EXTRA_TITLE, download.filename)
        }
        try {
            launcher.launch(intent)
        } catch (e: ActivityNotFoundException) {
            settleSave(PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, "no app can save it (no document provider)"))
        }
    }

    /** Drop the pending save, if any: delete its cache file and run its `done` with [failure]. */
    private fun settleSave(failure: PyreonDownloadProblem? = null) {
        val (_, file, done) = pendingSave ?: return
        pendingSave = null
        file.delete()
        done(failure)
    }

    fun onSaveResult(resultCode: Int, data: Intent?) {
        val (_, file, done) = pendingSave ?: return
        pendingSave = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            // The user cancelled the picker: their choice, not a failure.
            file.delete()
            done(null)
            return
        }
        // Copied off the main thread: it can be hundreds of megabytes.
        Thread {
            var failure: PyreonDownloadProblem? = null
            try {
                val out = context.contentResolver.openOutputStream(uri, "w")
                if (out == null) {
                    failure = PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, "the chosen location cannot be written")
                } else {
                    out.use { o -> file.inputStream().use { it.copyTo(o) } }
                }
            } catch (e: Exception) {
                failure = PyreonDownloadProblem(PYREON_DOWNLOAD_FAILED_SAVE, "writing to the chosen location failed: ${e.message}")
            } finally {
                file.delete()
                val settled = failure
                pyreonWebViewMainHandler.post { done(settled) }
            }
        }.start()
    }

    // ---- fullscreen video ----------------------------------------------------

    fun showCustomView(view: View, callback: WebChromeClient.CustomViewCallback) {
        val decor = context.findActivity()?.window?.decorView as? ViewGroup
        if (decor == null) {
            callback.onCustomViewHidden()
            return
        }
        hideCustomView()
        decor.addView(
            view,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        customView = view
        customViewCallback = callback
    }

    fun hideCustomView() {
        val view = customView ?: return
        (view.parent as? ViewGroup)?.removeView(view)
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
    }

    /** The view is going away: answer everything still pending. */
    fun release() {
        // Queued downloads are NOT dropped here: this also runs when a renderer
        // crash replaces the WebView, and a queued download outlives that; only
        // dispose() (the composable leaving) stops watching them (#4957).
        dropSink(unused = "the WebView was released")
        files.cancel()
        clearCapture(deleteFile = true)
        permissions.cancelAll()
        dismissDialog()
        hideCustomView()
        // A save the user has not answered is dropped with the view.
        settleSave()
    }
}

/** The WebChromeClient that routes every callback to [chrome]. */
internal class PyreonWebChromeClient(private val chrome: PyreonWebChrome) : WebChromeClient() {
    override fun onShowFileChooser(
        webView: WebView,
        filePathCallback: ValueCallback<Array<Uri>>,
        fileChooserParams: FileChooserParams,
    ): Boolean = chrome.showFileChooser(filePathCallback, fileChooserParams)

    override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) =
        chrome.geolocation(origin, callback)

    override fun onGeolocationPermissionsHidePrompt() = chrome.hideGeolocationPrompt()

    override fun onPermissionRequest(request: PermissionRequest) = chrome.mediaPermission(request)

    override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean =
        chrome.jsDialog(PyreonWebChrome.DialogKind.ALERT, url, message, null, result)

    override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean =
        chrome.jsDialog(PyreonWebChrome.DialogKind.CONFIRM, url, message, null, result)

    override fun onJsPrompt(
        view: WebView,
        url: String?,
        message: String?,
        defaultValue: String?,
        result: JsPromptResult,
    ): Boolean = chrome.jsDialog(PyreonWebChrome.DialogKind.PROMPT, url, message, defaultValue, result)

    override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean =
        chrome.openWindow(view, isUserGesture, resultMsg)

    override fun onShowCustomView(view: View, callback: CustomViewCallback) = chrome.showCustomView(view, callback)

    override fun onHideCustomView() = chrome.hideCustomView()
}

/**
 * The chrome for one PyreonWebView, with its Activity Result launchers. The
 * launchers exist only under an ActivityResultRegistryOwner (a
 * ComponentActivity — the scaffold's MainActivity, and every Compose test
 * host); without one the file input and runtime permission requests degrade
 * to "unavailable" instead of crashing the composition.
 */
@Composable
internal fun rememberPyreonWebChrome(): PyreonWebChrome {
    val context = LocalContext.current
    val chrome = remember(context) { PyreonWebChrome(context) }
    if (LocalActivityResultRegistryOwner.current != null) {
        val files = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            chrome.onFileResult(r.resultCode, r.data)
        }
        val perms = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
            chrome.deliverPermissions(r)
        }
        val save = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            chrome.onSaveResult(r.resultCode, r.data)
        }
        SideEffect {
            chrome.fileLauncher = files
            chrome.permissionLauncher = perms
            chrome.saveLauncher = save
        }
    }
    return chrome
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/**
 * Follow [url]'s redirects (HEAD, at most 5) to the URL the file is actually
 * served from, sending the page's cookies only to hops on its own origin
 * ([pyreonDownloadCookieAllowed]). DownloadManager would otherwise repeat the
 * Cookie header to every redirect target. Any failure keeps the last URL
 * reached. Blocking: call it off the main thread.
 */
internal fun pyreonResolveDownloadRedirects(url: String, allowedOrigin: String?, userAgent: String?): String {
    var current = url
    repeat(5) {
        val connection = try {
            java.net.URL(current).openConnection() as? java.net.HttpURLConnection ?: return current
        } catch (e: Exception) {
            return current
        }
        try {
            connection.instanceFollowRedirects = false
            connection.requestMethod = "HEAD"
            connection.connectTimeout = 10_000
            connection.readTimeout = 10_000
            if (!userAgent.isNullOrEmpty()) connection.setRequestProperty("User-Agent", userAgent)
            if (pyreonDownloadCookieAllowed(current, allowedOrigin)) {
                CookieManager.getInstance().getCookie(current)?.let { connection.setRequestProperty("Cookie", it) }
            }
            val code = connection.responseCode
            val location = connection.getHeaderField("Location")
            if (code !in 300..399 || location == null) return current
            val next = java.net.URL(java.net.URL(current), location).toString()
            if (pyreonWebViewDownloadRoute(next) != PyreonDownloadRoute.SYSTEM) return current
            current = next
        } catch (e: Exception) {
            return current
        } finally {
            connection.disconnect()
        }
    }
    return current
}
