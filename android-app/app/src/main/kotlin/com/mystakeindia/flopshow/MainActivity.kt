package com.mystakeindia.flopshow

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

class MainActivity : Activity() {
    companion object {
        private const val LIVE_APP_URL = "https://mystakeindia.com"
        private val ALLOWED_TOP_LEVEL_HOST_SUFFIXES = listOf(
            "mystakeindia.com",
            "flop-show-1.onrender.com",
            "flop-show.onrender.com",
            "onrender.com",
            "razorpay.com",
            "accounts.google.com",
            "google.com",
            "gstatic.com"
        )
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var swipeRefreshLayout: SwipeRefreshLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshFallbackRunnable: Runnable? = null

    private fun isTopLevelHostAllowed(hostRaw: String?): Boolean {
        val host = hostRaw?.lowercase()?.trim() ?: return false
        return ALLOWED_TOP_LEVEL_HOST_SUFFIXES.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
        }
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

        // Enable pull-to-refresh strictly when WebView is scrolled to top & no fullscreen video is active
        swipeRefreshLayout.setOnChildScrollUpCallback { _, _ ->
            customView != null || webView.scrollY > 0
        }
        webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            swipeRefreshLayout.isEnabled = (customView == null && scrollY == 0)
        }
        swipeRefreshLayout.setOnRefreshListener {
            refreshFallbackRunnable?.let { mainHandler.removeCallbacks(it) }
            val fallback = Runnable { stopRefreshingSpinner() }
            refreshFallbackRunnable = fallback
            mainHandler.postDelayed(fallback, 8000L)
            webView.reload()
        }

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        val defaultUa = settings.userAgentString ?: ""
        if (defaultUa.isNotEmpty()) {
            settings.userAgentString = defaultUa
                .replace("; wv", "")
                .replace("Version/4.0 ", "")
                .trim()
        }
        settings.setSupportMultipleWindows(true)
        settings.javaScriptCanOpenWindowsAutomatically = false

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: ""

                if (scheme == "upi" || scheme == "mailto" || scheme == "tel") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {}
                    return true
                }

                // Allow embedded iframe & sub-frame stream/token loads freely without blocking players
                if (request.isForMainFrame == false) {
                    return false
                }

                // Top-level navigation guard: permit only first-party app, Render API, and auth/payment hosts
                if (scheme == "http" || scheme == "https") {
                    if (isTopLevelHostAllowed(uri.host)) {
                        return false
                    }
                    return true
                }

                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                stopRefreshingSpinner()
                try {
                    view?.evaluateJavascript("window.__FLOPSHOW_ANDROID_APK__ = true;", null)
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
                return false
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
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
                val view = customView ?: return
                rootContainer.removeView(view)
                customView = null
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
                swipeRefreshLayout.isEnabled = (webView.scrollY == 0)
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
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

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(LIVE_APP_URL)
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

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (customView != null) {
            webView.webChromeClient?.onHideCustomView()
            return
        }
        if (webView.canGoBack()) {
            webView.goBack()
            return
        }
        super.onBackPressed()
    }
}
