package com.mystakeindia.flopshow

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.app.ProgressDialog
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : Activity() {
    companion object {
        private const val LIVE_APP_URL = "https://mystakeindia.com"
        private const val PRIMARY_VERSION_URL = "https://mystakeindia.com/api/app/version"
        private const val FALLBACK_VERSION_URL = "https://flop-show-29a2.onrender.com/api/app/version"
        private const val FALLBACK_APK_URL = "https://flop-show-29a2.onrender.com/api/app/download-apk"
        private val ALLOWED_TOP_LEVEL_HOST_SUFFIXES = listOf(
            "mystakeindia.com",
            "flop-show-29a2.onrender.com",
            "flop-show.onrender.com",
            "onrender.com",
            "razorpay.com",
            "accounts.google.com",
            "google.com",
            "gstatic.com"
        )
        private val DEFAULT_EMBED_HOST_SUFFIXES = listOf(
            "vidout.pages.dev",
            "rozgarlelo.modiplay.xyz",
            "nxsha.space",
            "player.moonflix.website",
            "peachify.net",
            "bingeapi.st",
            "embedwave.cc",
            "api.codespecters.com",
            "vidprime.top"
        )
        private val SOCIAL_EXTERNAL_HOST_SUFFIXES = listOf(
            "facebook.com",
            "fb.com",
            "m.facebook.com",
            "l.facebook.com",
            "fb.watch",
            "instagram.com",
            "t.me",
            "telegram.me",
            "telegram.org",
            "whatsapp.com",
            "wa.me",
            "youtube.com",
            "youtu.be",
            "x.com",
            "twitter.com",
            "linkedin.com"
        )
    }

    @Volatile
    private var dynamicEmbedHostSuffixes: List<String> = DEFAULT_EMBED_HOST_SUFFIXES

    private lateinit var rootContainer: FrameLayout
    private lateinit var swipeRefreshLayout: SwipeRefreshLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshFallbackRunnable: Runnable? = null
    private var pendingOtaApkUrl: String? = null
    private var updatePromptShown = false
    private var otaDownloading = false
    private var hasPausedOnce = false
    private var isWebPlayerActive = false
    private var isWebLandscapeFullscreen = false
    private var isWebMenuOpen = false
    private var pendingResetSplashOnLaunch = false

    private fun withFreshCacheBuster(rawUrl: String): String {
        return try {
            val parsed = Uri.parse(rawUrl)
            val builder = parsed.buildUpon().clearQuery()
            for (name in parsed.queryParameterNames) {
                if (name == "_v") continue
                for (value in parsed.getQueryParameters(name)) {
                    builder.appendQueryParameter(name, value)
                }
            }
            builder.appendQueryParameter("_v", System.currentTimeMillis().toString())
            builder.build().toString()
        } catch (_: Exception) {
            val sep = if (rawUrl.contains("?")) "&" else "?"
            "$rawUrl${sep}_v=${System.currentTimeMillis()}"
        }
    }

    private fun isTopLevelHostAllowed(hostRaw: String?): Boolean {
        val host = hostRaw?.lowercase()?.trim() ?: return false
        return ALLOWED_TOP_LEVEL_HOST_SUFFIXES.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
        }
    }

    private fun isEmbedHostAllowed(hostRaw: String?): Boolean {
        val host = hostRaw?.lowercase()?.trim() ?: return false
        return dynamicEmbedHostSuffixes.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
        }
    }

    private fun isSocialExternalHostAllowed(hostRaw: String?): Boolean {
        val host = hostRaw?.lowercase()?.trim() ?: return false
        return SOCIAL_EXTERNAL_HOST_SUFFIXES.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
        }
    }

    private fun openExternalUri(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Exception) {}
    }

    private fun stopRefreshingSpinner() {
        refreshFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
        refreshFallbackRunnable = null
        if (::swipeRefreshLayout.isInitialized && swipeRefreshLayout.isRefreshing) {
            swipeRefreshLayout.isRefreshing = false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        window.statusBarColor = Color.parseColor("#0A0A0C")
        window.navigationBarColor = Color.parseColor("#0A0A0C")

        rootContainer = FrameLayout(this)
        rootContainer.setBackgroundColor(Color.parseColor("#0A0A0C"))

        swipeRefreshLayout = SwipeRefreshLayout(this)
        swipeRefreshLayout.setProgressBackgroundColorSchemeColor(Color.parseColor("#0A0A0F"))
        swipeRefreshLayout.setColorSchemeColors(
            Color.parseColor("#E50914"),
            Color.parseColor("#F5C518")
        )

        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#0A0A0C"))
        webView.addJavascriptInterface(AndroidAppBridge(), "AndroidBridge")

        swipeRefreshLayout.addView(
            webView,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        rootContainer.addView(
            swipeRefreshLayout,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        // Enable pull-to-refresh strictly when WebView is scrolled to top & no fullscreen/active player/menu is open
        swipeRefreshLayout.setOnChildScrollUpCallback { _, _ ->
            customView != null || isWebPlayerActive || isWebMenuOpen || webView.scrollY > 0
        }
        webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            swipeRefreshLayout.isEnabled = (customView == null && !isWebPlayerActive && !isWebMenuOpen && scrollY == 0)
        }
        swipeRefreshLayout.setOnRefreshListener {
            refreshFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
            val fallback = Runnable { stopRefreshingSpinner() }
            refreshFallbackRunnable = fallback
            mainHandler.postDelayed(fallback, 8000L)
            webView.clearCache(true)
            val currentUrl = webView.url
            val targetUrl = if (!currentUrl.isNullOrBlank() && isTopLevelHostAllowed(Uri.parse(currentUrl).host)) {
                withFreshCacheBuster(currentUrl)
            } else {
                withFreshCacheBuster(LIVE_APP_URL)
            }
            webView.loadUrl(targetUrl)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        }

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
        }
        @Suppress("DEPRECATION")
        settings.saveFormData = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.allowFileAccessFromFileURLs = false
        settings.allowUniversalAccessFromFileURLs = false
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        // Preserve the default Android WebView User-Agent untouched (no UA spoofing)
        settings.setSupportMultipleWindows(true)
        settings.javaScriptCanOpenWindowsAutomatically = false

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: ""
                val isMainFrame = request.isForMainFrame == true

                // Only allow native UPI/mailto/tel/social intents when initiated directly in main app frame
                if (scheme in listOf("upi", "mailto", "tel", "tg", "fb", "instagram", "whatsapp")) {
                    if (!isMainFrame) return true
                    openExternalUri(uri)
                    return true
                }

                // Block non-HTTPS schemes including intent://, market://, http://, javascript:, etc.
                if (scheme != "https") {
                    return true
                }

                // Main frame navigation guard: stay inside app/auth/payment hosts OR open social links externally
                if (isMainFrame) {
                    if (isTopLevelHostAllowed(uri.host)) {
                        return false
                    }
                    if (isSocialExternalHostAllowed(uri.host)) {
                        openExternalUri(uri)
                    }
                    return true
                }

                // Sub-frame navigation guard: permit only first-party or remote-config-whitelisted embed hosts
                if (isTopLevelHostAllowed(uri.host) || isEmbedHostAllowed(uri.host)) {
                    return false
                }

                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                stopRefreshingSpinner()
                try {
                    val vNameSafe = BuildConfig.VERSION_NAME.replace("\"", "")
                    val resetSplashJs = if (pendingResetSplashOnLaunch) {
                        pendingResetSplashOnLaunch = false
                        "try{sessionStorage.removeItem('flopshow_startup_splash_seen_v1');window.dispatchEvent(new Event('flopshow:cold-launch'));}catch(e){}"
                    } else {
                        ""
                    }
                    view?.evaluateJavascript(
                        "window.__FLOPSHOW_ANDROID_APK__ = true; window.__FLOPSHOW_APK_VERSION_CODE__ = ${BuildConfig.VERSION_CODE}; window.__FLOPSHOW_APK_VERSION_NAME__ = \"$vNameSafe\"; $resetSplashJs",
                        null
                    )
                } catch (_: Exception) {}
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    stopRefreshingSpinner()
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                // Allow explicitly user-tapped external social links outside active playback,
                // while strictly blocking all popup/new-tab windows from third-party embeds.
                if (isUserGesture && !isWebPlayerActive) {
                    try {
                        val hit = view?.hitTestResult
                        val extra = hit?.extra?.trim()
                        if (!extra.isNullOrEmpty() && (hit.type == WebView.HitTestResult.SRC_ANCHOR_TYPE || hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) {
                            val parsed = Uri.parse(extra)
                            if (parsed.scheme?.lowercase() == "https" && isSocialExternalHostAllowed(parsed.host)) {
                                openExternalUri(parsed)
                                return false
                            }
                        }
                        val transport = resultMsg?.obj as? WebView.WebViewTransport
                        if (transport != null) {
                            val tempWebView = WebView(this@MainActivity)
                            tempWebView.webViewClient = object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(v: WebView?, req: WebResourceRequest?): Boolean {
                                    val targetUri = req?.url
                                    if (targetUri != null && targetUri.scheme?.lowercase() == "https" && isSocialExternalHostAllowed(targetUri.host)) {
                                        openExternalUri(targetUri)
                                    }
                                    try { v?.destroy() } catch (_: Exception) {}
                                    return true
                                }
                            }
                            transport.webView = tempWebView
                            resultMsg.sendToTarget()
                            mainHandler.postDelayed({
                                try { tempWebView.destroy() } catch (_: Exception) {}
                            }, 1500L)
                            return true
                        }
                    } catch (_: Exception) {}
                }
                return false
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                isWebLandscapeFullscreen = true
                stopRefreshingSpinner()
                swipeRefreshLayout.isEnabled = false
                rootContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            }

            override fun onHideCustomView() {
                exitCustomFullscreenKeepPlaying()
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url))
                request.setMimeType(mimeType)
                request.addRequestHeader("User-Agent", userAgent)
                request.setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    URLUtil.guessFileName(url, contentDisposition, mimeType)
                )
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
            } catch (_: Exception) {}
        }

        webView.clearCache(true)
        if (savedInstanceState != null) {
            pendingResetSplashOnLaunch = false
            webView.restoreState(savedInstanceState)
        } else {
            pendingResetSplashOnLaunch = true
            webView.loadUrl(withFreshCacheBuster(LIVE_APP_URL))
        }

        checkForAppUpdateOnLaunch()
    }

    private fun checkForAppUpdateOnLaunch() {
        if (updatePromptShown) return
        Thread {
            for (versionUrl in listOf(PRIMARY_VERSION_URL, FALLBACK_VERSION_URL)) {
                var conn: HttpURLConnection? = null
                try {
                    conn = (URL(versionUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 5000
                        readTimeout = 5000
                        setRequestProperty("Accept", "application/json")
                        setRequestProperty("User-Agent", "MyStakeIndia-Android/${BuildConfig.VERSION_NAME}")
                    }
                    if (conn.responseCode in 200..299) {
                        val body = conn.inputStream.bufferedReader().use { it.readText() }
                        val json = JSONObject(body)
                        val serverVersionCode = json.optInt("versionCode", 0)
                        val serverVersionName = json.optString("versionName", "1.0.$serverVersionCode")
                        val downloadUrl = json.optString("downloadUrl", "").ifBlank { FALLBACK_APK_URL }

                        if (serverVersionCode > BuildConfig.VERSION_CODE) {
                            mainHandler.post {
                                if (!isFinishing && !isDestroyed && !updatePromptShown) {
                                    updatePromptShown = true
                                    showOtaUpdateDialog(serverVersionName, downloadUrl)
                                }
                            }
                        }
                        return@Thread
                    }
                } catch (_: Exception) {
                    // Try fallback endpoint
                } finally {
                    try {
                        conn?.disconnect()
                    } catch (_: Exception) {}
                }
            }
        }.start()
    }

    private fun showOtaUpdateDialog(versionName: String, downloadUrl: String) {
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("New Update Available (v$versionName)")
            .setMessage("A newer version of MyStakeIndia is ready with improvements and fixes. Install directly inside the app.")
            .setCancelable(true)
            .setPositiveButton("Update Now") { _, _ ->
                startOtaUpdateFlow(downloadUrl)
            }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun startOtaUpdateFlow(downloadUrl: String) {
        if (otaDownloading) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingOtaApkUrl = downloadUrl
            Toast.makeText(
                this,
                "Allow 'Install unknown apps' for MyStakeIndia, then return to finish the update.",
                Toast.LENGTH_LONG
            ).show()
            try {
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
                startActivity(permIntent)
            } catch (_: Exception) {
                pendingOtaApkUrl = null
            }
            return
        }
        downloadAndInstallApk(downloadUrl)
    }

    @Suppress("DEPRECATION")
    private fun downloadAndInstallApk(primaryUrl: String) {
        if (otaDownloading) return
        otaDownloading = true

        val progressDialog = ProgressDialog(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).apply {
            setTitle("Updating MyStakeIndia")
            setMessage("Downloading latest version...")
            setProgressStyle(ProgressDialog.STYLE_HORIZONTAL)
            isIndeterminate = true
            max = 100
            setCancelable(false)
            show()
        }

        Thread {
            val updatesDir = File(cacheDir, "updates").apply { if (!exists()) mkdirs() }
            val targetApk = File(updatesDir, "MyStakeIndia.apk")
            if (targetApk.exists()) {
                try { targetApk.delete() } catch (_: Exception) {}
            }

            val candidates = listOf(primaryUrl, FALLBACK_APK_URL).distinct()
            var downloaded = false
            for (apkUrl in candidates) {
                var conn: HttpURLConnection? = null
                try {
                    conn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = true
                        connectTimeout = 10000
                        readTimeout = 30000
                        setRequestProperty("User-Agent", "MyStakeIndia-Android/${BuildConfig.VERSION_NAME}")
                    }
                    if (conn.responseCode in 200..299) {
                        val totalBytes = conn.contentLengthLong
                        if (totalBytes > 0) {
                            mainHandler.post {
                                if (progressDialog.isShowing) {
                                    progressDialog.isIndeterminate = false
                                }
                            }
                        }
                        conn.inputStream.use { input ->
                            FileOutputStream(targetApk).use { output ->
                                val buffer = ByteArray(16 * 1024)
                                var read: Int
                                var bytesCopied = 0L
                                while (input.read(buffer).also { read = it } != -1) {
                                    output.write(buffer, 0, read)
                                    bytesCopied += read
                                    if (totalBytes > 0) {
                                        val pct = ((bytesCopied * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                        mainHandler.post {
                                            if (progressDialog.isShowing) {
                                                progressDialog.progress = pct
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if (targetApk.exists() && targetApk.length() > 100_000L) {
                            downloaded = true
                            break
                        }
                    }
                } catch (_: Exception) {
                    // try fallback URL
                } finally {
                    try {
                        conn?.disconnect()
                    } catch (_: Exception) {}
                }
            }

            mainHandler.post {
                otaDownloading = false
                try {
                    if (progressDialog.isShowing) progressDialog.dismiss()
                } catch (_: Exception) {}

                if (!downloaded || !targetApk.exists()) {
                    Toast.makeText(
                        this@MainActivity,
                        "Update download failed. Please try again shortly.",
                        Toast.LENGTH_LONG
                    ).show()
                    return@post
                }

                try {
                    val contentUri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${packageName}.fileprovider",
                        targetApk
                    )
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(contentUri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(installIntent)
                } catch (_: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "Unable to open package installer automatically.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }.start()
    }

    inner class AndroidAppBridge {
        @JavascriptInterface
        fun setAllowedEmbedHosts(hostsCsv: String) {
            val parsed = hostsCsv.split(",")
                .map { it.trim().lowercase() }
                .filter { it.isNotEmpty() && !it.contains(" ") && it.contains(".") }
                .distinct()
            if (parsed.isNotEmpty()) {
                dynamicEmbedHostSuffixes = (DEFAULT_EMBED_HOST_SUFFIXES + parsed).distinct()
            }
        }

        @JavascriptInterface
        fun setPlaybackActive(active: Boolean) {
            mainHandler.post {
                isWebPlayerActive = active
                swipeRefreshLayout.isEnabled = (customView == null && !active && !isWebMenuOpen && webView.scrollY == 0)
            }
        }

        @JavascriptInterface
        fun setLandscapeFullscreenActive(active: Boolean) {
            mainHandler.post {
                isWebLandscapeFullscreen = active
                if (active) {
                    swipeRefreshLayout.isEnabled = false
                } else {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
                    swipeRefreshLayout.isEnabled = (customView == null && !isWebPlayerActive && !isWebMenuOpen && webView.scrollY == 0)
                }
            }
        }

        @JavascriptInterface
        fun setPullToRefreshEnabled(enabled: Boolean) {
            mainHandler.post {
                isWebMenuOpen = !enabled
                swipeRefreshLayout.isEnabled = (enabled && customView == null && !isWebPlayerActive && webView.scrollY == 0)
            }
        }

        @JavascriptInterface
        fun syncLatestApp() {
            reloadFresh()
        }

        @JavascriptInterface
        fun reloadFresh() {
            mainHandler.post {
                if (customView != null || isWebPlayerActive) return@post
                stopRefreshingSpinner()
                webView.clearCache(true)
                val currentUrl = webView.url
                val targetUrl = if (!currentUrl.isNullOrBlank() && isTopLevelHostAllowed(Uri.parse(currentUrl).host)) {
                    withFreshCacheBuster(currentUrl)
                } else {
                    withFreshCacheBuster(LIVE_APP_URL)
                }
                webView.loadUrl(targetUrl)
            }
        }

        @JavascriptInterface
        fun installApkUpdate(downloadUrl: String) {
            mainHandler.post {
                val url = downloadUrl.takeIf { it.startsWith("http") } ?: FALLBACK_APK_URL
                startOtaUpdateFlow(url)
            }
        }

        @JavascriptInterface
        fun openExternalUrl(rawUrl: String) {
            mainHandler.post {
                try {
                    val parsed = Uri.parse(rawUrl.trim())
                    val scheme = parsed.scheme?.lowercase() ?: ""
                    if (scheme == "https" && isSocialExternalHostAllowed(parsed.host)) {
                        openExternalUri(parsed)
                    }
                } catch (_: Exception) {}
            }
        }
    }

    override fun onPause() {
        hasPausedOnce = true
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        val pendingUrl = pendingOtaApkUrl
        if (pendingUrl != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls())) {
            pendingOtaApkUrl = null
            downloadAndInstallApk(pendingUrl)
            return
        }
        if (hasPausedOnce && ::webView.isInitialized) {
            hasPausedOnce = false
            // Never reload WebView on resume (preserves Android Autofill / Password Manager & modal state)
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('flopshow:app-resumed'));",
                    null
                )
            } catch (_: Exception) {}
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        stopRefreshingSpinner()
        super.onDestroy()
    }

    private fun exitCustomFullscreenKeepPlaying() {
        val view = customView
        if (view != null) {
            rootContainer.removeView(view)
            customView = null
            customViewCallback?.onCustomViewHidden()
            customViewCallback = null
        }
        isWebLandscapeFullscreen = false
        swipeRefreshLayout.isEnabled = (!isWebMenuOpen && !isWebPlayerActive && webView.scrollY == 0)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        try {
            webView.evaluateJavascript(
                "window.dispatchEvent(new Event('flopshow:exit-fullscreen-keep-playing'));",
                null
            )
        } catch (_: Exception) {}
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (customView != null) {
            exitCustomFullscreenKeepPlaying()
            return
        }
        if (isWebLandscapeFullscreen) {
            isWebLandscapeFullscreen = false
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            swipeRefreshLayout.isEnabled = (!isWebMenuOpen && !isWebPlayerActive && webView.scrollY == 0)
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('flopshow:exit-fullscreen-keep-playing'));",
                    null
                )
            } catch (_: Exception) {}
            return
        }
        if (webView.canGoBack()) {
            webView.goBack()
            return
        }
        super.onBackPressed()
    }
}
