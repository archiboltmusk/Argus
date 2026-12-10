package __PACKAGE_NAME__

import android.app.AlertDialog
import android.app.PictureInPictureParams
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Rational
import android.util.TypedValue
import android.view.GestureDetector
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.AudioAttributes as Media3AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import org.json.JSONArray
import org.json.JSONObject
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.File
import java.lang.ref.WeakReference
import java.util.Locale

/**
 * Full-screen dual-engine native Android video player for Argus.
 * Combines Media3 ExoPlayer (hardware MediaCodec) + LibVLC (full MKV/HEVC/AC3/EAC3/DTS/ASS decode)
 * inside the APK with automatic format fallback, D-Pad TV remote HUD, audio boost, and
 * warm-amber projector subtitles.
 */
@Suppress("UnsafeOptInUsageError")
class ArgusNativePlayerActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_URL = "url"
        const val EXTRA_TITLE = "title"
        const val EXTRA_SUBTITLE_URL = "subtitleUrl"
        const val EXTRA_START_MS = "startPositionMs"
        const val EXTRA_ENGINE = "preferredEngine"
        const val EXTRA_HEADERS = "headersJson"
        const val EXTRA_PROJECTOR = "projectorMode"
        const val EXTRA_LOW_RAM = "lowRam"
        const val EXTRA_SUB_FONT_FAMILY = "subFontFamily"
        const val EXTRA_SUB_FONT_DATA_URL = "subFontDataUrl"
        const val EXTRA_SUB_FONT_SIZE = "subFontSize"
        const val EXTRA_DV_FALLBACK = "dvFallback"
        const val EXTRA_PREFERRED_AUDIO_LANG = "preferredAudioLang"
        const val EXTRA_PREFERRED_SUB_LANG = "preferredSubLang"
        const val EXTRA_PASSTHROUGH = "passthrough"
        const val EXTRA_KEYSTONE_OVERSCAN_PCT = "keystoneOverscanPct"
        const val EXTRA_WALL_COLOR_TINT = "wallColorTint"
        const val EXTRA_CONTRAST_BOOST = "contrastBoost"
        const val EXTRA_GAMMA_LIFT = "gammaLift"
        const val EXTRA_HIGH_CONTRAST_SUBS = "highContrastSubs"

        fun createIntent(
            context: Context,
            url: String,
            title: String,
            subtitleUrl: String,
            startPositionMs: Long,
            preferredEngine: String,
            headersJson: String,
            projectorMode: Boolean,
            lowRam: Boolean,
            subFontFamily: String = "",
            subFontDataUrl: String = "",
            subFontSize: Int = 46,
            dvFallback: Boolean = false,
            preferredAudioLang: String = "",
            preferredSubLang: String = "",
            passthrough: Boolean = false,
            keystoneOverscanPct: Int = 5,
            wallColorTint: String = "white",
            contrastBoost: Int = 8,
            gammaLift: Int = 2,
            highContrastSubs: Boolean = true
        ): Intent {
            return Intent(context, ArgusNativePlayerActivity::class.java).apply {
                putExtra(EXTRA_URL, url)
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_SUBTITLE_URL, subtitleUrl)
                putExtra(EXTRA_START_MS, startPositionMs)
                putExtra(EXTRA_ENGINE, preferredEngine)
                putExtra(EXTRA_HEADERS, headersJson)
                putExtra(EXTRA_PROJECTOR, projectorMode)
                putExtra(EXTRA_LOW_RAM, lowRam)
                putExtra(EXTRA_SUB_FONT_FAMILY, subFontFamily)
                putExtra(EXTRA_SUB_FONT_DATA_URL, subFontDataUrl)
                putExtra(EXTRA_SUB_FONT_SIZE, subFontSize)
                putExtra(EXTRA_DV_FALLBACK, dvFallback)
                putExtra(EXTRA_PREFERRED_AUDIO_LANG, preferredAudioLang)
                putExtra(EXTRA_PREFERRED_SUB_LANG, preferredSubLang)
                putExtra(EXTRA_PASSTHROUGH, passthrough)
                putExtra(EXTRA_KEYSTONE_OVERSCAN_PCT, keystoneOverscanPct)
                putExtra(EXTRA_WALL_COLOR_TINT, wallColorTint)
                putExtra(EXTRA_CONTRAST_BOOST, contrastBoost)
                putExtra(EXTRA_GAMMA_LIFT, gammaLift)
                putExtra(EXTRA_HIGH_CONTRAST_SUBS, highContrastSubs)
            }
        }
    }

    private lateinit var rootLayout: FrameLayout
    private lateinit var exoView: PlayerView
    private lateinit var vlcView: VLCVideoLayout
    private lateinit var topHud: LinearLayout
    private lateinit var overlayHud: LinearLayout
    private lateinit var gesturePill: TextView
    private lateinit var scrubPreviewImage: ImageView
    private lateinit var loadingSpinner: ProgressBar
    private lateinit var titleText: TextView
    private lateinit var engineBadge: TextView
    private lateinit var clockText: TextView
    private lateinit var timeText: TextView
    private lateinit var seekBar: SeekBar
    private lateinit var btnPlayPause: Button
    private lateinit var btnAudio: Button
    private lateinit var btnSub: Button
    private lateinit var btnSpeed: Button
    private lateinit var btnAspect: Button
    private lateinit var btnNight: Button
    private lateinit var btnAnime4k: Button
    private lateinit var btnBuffer: Button
    private lateinit var btnEngine: Button
    private lateinit var btnBoost: Button
    private lateinit var btnPip: Button
    private lateinit var btnRotate: Button
    private lateinit var btnSleep: Button
    private lateinit var btnLock: Button
    private lateinit var btnUnlockOverlay: Button
    private lateinit var btnSkipPrompt: Button
    private var skipTargetMs: Long = -1L
    private var isLocked: Boolean = false
    private var isLandscapeLocked: Boolean = true
    private var sleepTimerMinutes: Int = 0
    private val sleepTimerRunnable = Runnable {
        showGesturePill("Sleep timer ended")
        finishPlayback()
    }
    private val hideUnlockOverlayRunnable = Runnable { btnUnlockOverlay.visibility = View.GONE }

    private var exoPlayer: ExoPlayer? = null
    private var simpleCache: SimpleCache? = null
    private var seekBufferMb: Int = 256
    private var libVlc: LibVLC? = null
    private var vlcPlayer: MediaPlayer? = null
    private var loudnessEnhancer: LoudnessEnhancer? = null

    private var streamUrl: String = ""
    private var streamTitle: String = "Argus"
    private var subtitleUrl: String = ""
    private var headersMap: Map<String, String> = emptyMap()
    private var projectorMode: Boolean = true
    private var lowRamMode: Boolean = false
    private var subFontFamily: String = ""
    private var subFontDataUrl: String = ""
    private var subFontSize: Int = 46
    private var dvFallbackEnabled: Boolean = false
    private var preferredAudioLang: String = ""
    private var preferredSubLang: String = ""
    private var passthroughEnabled: Boolean = false
    private var keystoneOverscanPct: Int = 5
    private var wallColorTint: String = "white"
    private var contrastBoost: Int = 8
    private var gammaLift: Int = 2
    private var highContrastSubs: Boolean = true
    private var vlcVideoWidth: Int = 0
    private var vlcVideoHeight: Int = 0
    private var vlcVideoFps: Float = 0f
    private var customSubFontPath: String? = null
    private var customSubTypeface: Typeface? = null
    private var activeEngine: String = "exoplayer"
    private var fallbackAttempted: Boolean = false
    private var pendingStartMs: Long = 0L
    private var boostEnabled: Boolean = false
    private var nightModeLevel: Int = 0
    private var anime4kEnabled: Boolean = false
    private var hudVisible: Boolean = true
    private var isSeekingBar: Boolean = false
    private val speedPresets = floatArrayOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f)
    private var currentSpeedIndex: Int = 1
    private var isFillAspect: Boolean = false
    private var subtitleDelayMs: Long = 0L
    private var audioDelayMs: Long = 0L
    private var autoFrameRateEnabled: Boolean = true
    private var gestureStartBrightness: Float = -1f
    private var gestureStartVolume: Int = -1
    private var gestureSeekActive: Boolean = false
    private var gestureSeekStartMs: Long = 0L
    private var gestureSeekDeltaMs: Long = 0L
    private val hideGesturePillRunnable = Runnable { gesturePill.visibility = View.GONE }

    private val uiHandler = Handler(Looper.getMainLooper())
    private val hideHudRunnable = Runnable { setHudVisible(false) }
    private val pollRunnable = object : Runnable {
        override fun run() {
            syncProgressUi()
            uiHandler.postDelayed(this, 400L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        ArgusNativePlayerState.activityRef = WeakReference(this)

        readExtras(intent)
        if (!projectorMode) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
        buildViews()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (hudVisible) {
                    setHudVisible(false)
                } else {
                    finishPlayback()
                }
            }
        })
        applyImmersiveFullscreen()
        startConfiguredEngine(pendingStartMs)
        uiHandler.post(pollRunnable)
        scheduleHudAutoHide()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        releasePlayers()
        fallbackAttempted = false
        readExtras(intent)
        titleText.text = streamTitle
        startConfiguredEngine(pendingStartMs)
        setHudVisible(true)
    }

    private fun readExtras(srcIntent: Intent) {
        streamUrl = srcIntent.getStringExtra(EXTRA_URL) ?: ""
        streamTitle = srcIntent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "Argus"
        subtitleUrl = srcIntent.getStringExtra(EXTRA_SUBTITLE_URL) ?: ""
        pendingStartMs = srcIntent.getLongExtra(EXTRA_START_MS, 0L).coerceAtLeast(0L)
        projectorMode = srcIntent.getBooleanExtra(EXTRA_PROJECTOR, true)
        lowRamMode = srcIntent.getBooleanExtra(EXTRA_LOW_RAM, false)
        subFontFamily = srcIntent.getStringExtra(EXTRA_SUB_FONT_FAMILY) ?: ""
        subFontDataUrl = srcIntent.getStringExtra(EXTRA_SUB_FONT_DATA_URL) ?: ""
        subFontSize = srcIntent.getIntExtra(EXTRA_SUB_FONT_SIZE, 46).coerceIn(24, 72)
        dvFallbackEnabled = srcIntent.getBooleanExtra(EXTRA_DV_FALLBACK, false)
        preferredAudioLang = srcIntent.getStringExtra(EXTRA_PREFERRED_AUDIO_LANG) ?: ""
        preferredSubLang = srcIntent.getStringExtra(EXTRA_PREFERRED_SUB_LANG) ?: ""
        passthroughEnabled = srcIntent.getBooleanExtra(EXTRA_PASSTHROUGH, false)
        keystoneOverscanPct = srcIntent.getIntExtra(EXTRA_KEYSTONE_OVERSCAN_PCT, 5).coerceIn(0, 12)
        wallColorTint = srcIntent.getStringExtra(EXTRA_WALL_COLOR_TINT) ?: "white"
        contrastBoost = srcIntent.getIntExtra(EXTRA_CONTRAST_BOOST, 8).coerceIn(-20, 40)
        gammaLift = srcIntent.getIntExtra(EXTRA_GAMMA_LIFT, 2).coerceIn(-10, 20)
        highContrastSubs = srcIntent.getBooleanExtra(EXTRA_HIGH_CONTRAST_SUBS, true)
        vlcVideoWidth = 0
        vlcVideoHeight = 0
        vlcVideoFps = 0f
        resolveCustomSubFont()
        boostEnabled = projectorMode
        ArgusNativePlayerState.volumeBoostEnabled = boostEnabled

        val parsedHeaders = LinkedHashMap<String, String>()
        val rawHeaders = srcIntent.getStringExtra(EXTRA_HEADERS) ?: "{}"
        try {
            val obj = JSONObject(rawHeaders)
            val keys = obj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = obj.optString(k, "")
                if (k.isNotBlank() && v.isNotBlank()) parsedHeaders[k] = v
            }
        } catch (_: Throwable) {
        }
        headersMap = parsedHeaders

        val pref = (srcIntent.getStringExtra(EXTRA_ENGINE) ?: "auto").lowercase(Locale.US)
        activeEngine = when (pref) {
            "libvlc", "vlc" -> "libvlc"
            "exoplayer" -> "exoplayer"
            else -> if (shouldPreferLibVlc(streamUrl, subtitleUrl)) "libvlc" else "exoplayer"
        }
        ArgusNativePlayerState.resetForLoad(activeEngine, pendingStartMs)
    }

    private fun shouldPreferLibVlc(url: String, sub: String): Boolean {
        val lower = url.lowercase(Locale.US)
        val subLower = sub.lowercase(Locale.US)
        return lower.contains(".mkv") ||
            lower.contains(".avi") ||
            lower.contains(".ts") ||
            lower.contains(".flv") ||
            lower.contains(".wmv") ||
            lower.contains("dts") ||
            lower.contains("ac3") ||
            lower.contains("eac3") ||
            lower.contains("truehd") ||
            lower.contains("hevc") ||
            lower.contains("x265") ||
            lower.contains("dv7") ||
            lower.contains("dvhe") ||
            lower.contains("dvh1") ||
            (dvFallbackEnabled && (lower.contains("dolby") || lower.contains("vision") || lower.contains("hdr"))) ||
            subLower.endsWith(".ass") ||
            subLower.endsWith(".ssa")
    }

    private fun buildViews() {
        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }

        val insetH = if (projectorMode) dp(keystoneOverscanPct * 6) else 0
        val insetV = if (projectorMode) dp(keystoneOverscanPct * 4) else 0

        exoView = PlayerView(this).apply {
            useController = false
            setBackgroundColor(Color.BLACK)
            val fg = if (projectorMode && highContrastSubs) Color.parseColor("#FFF8E7") else Color.WHITE
            val bg = if (projectorMode && highContrastSubs) Color.argb(185, 0, 0, 0) else Color.argb(120, 0, 0, 0)
            subtitleView?.setStyle(
                CaptionStyleCompat(
                    fg,
                    bg,
                    Color.TRANSPARENT,
                    CaptionStyleCompat.EDGE_TYPE_OUTLINE,
                    Color.BLACK,
                    customSubTypeface
                )
            )
            subtitleView?.setFixedTextSize(TypedValue.COMPLEX_UNIT_SP, (subFontSize * 0.45f).coerceIn(14f, 34f))
            if (insetH > 0 || insetV > 0) {
                subtitleView?.setPadding(insetH, 0, insetH, insetV)
            }
        }

        vlcView = VLCVideoLayout(this).apply {
            visibility = View.GONE
        }

        loadingSpinner = ProgressBar(this).apply {
            isIndeterminate = true
            visibility = View.VISIBLE
        }
        val spinnerParams = FrameLayout.LayoutParams(
            dp(54),
            dp(54),
            Gravity.CENTER
        )

        topHud = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = makeRoundedDrawable(Color.argb(195, 14, 17, 24), Color.argb(46, 255, 255, 255), 18f, 1f)
            if (projectorMode) {
                setPadding(dp(20) + insetH, dp(12) + insetV, dp(20) + insetH, dp(12))
            } else {
                setPadding(dp(14), dp(10), dp(14), dp(10))
            }
        }

        val btnBack = makeHudButton("←") { finishPlayback() }
        titleText = TextView(this).apply {
            text = streamTitle
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (projectorMode) 20f else 16f)
            setTypeface(null, Typeface.BOLD)
            maxLines = 1
            setPadding(dp(10), 0, dp(10), 0)
        }
        val titleLp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)

        engineBadge = TextView(this).apply {
            setTextColor(Color.parseColor("#E8A95C"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTypeface(null, Typeface.BOLD)
            background = makeRoundedDrawable(Color.argb(60, 232, 169, 92), Color.argb(110, 232, 169, 92), 12f, 1f)
            setPadding(dp(8), dp(4), dp(8), dp(4))
        }
        val btnInfo = makeHudButton("Info") { showStreamInfoDialog() }
        btnRotate = makeHudButton("Rotate") { toggleOrientation() }.apply {
            visibility = if (isTvDevice() || projectorMode) View.GONE else View.VISIBLE
        }
        btnPip = makeHudButton("PiP") { enterPiPMode() }.apply {
            val isTv = isTvDevice()
            visibility = if (isTv || projectorMode || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) View.GONE else View.VISIBLE
        }

        clockText = TextView(this).apply {
            setTextColor(Color.parseColor("#9CA3AF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(8), 0, dp(8), 0)
        }
        topHud.addView(btnBack)
        topHud.addView(titleText, titleLp)
        topHud.addView(clockText)
        topHud.addView(engineBadge)
        topHud.addView(btnInfo)
        topHud.addView(btnRotate)
        topHud.addView(btnPip)

        overlayHud = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = makeRoundedDrawable(Color.argb(205, 14, 17, 24), Color.argb(46, 255, 255, 255), 20f, 1f)
            if (projectorMode) {
                setPadding(dp(24) + insetH, dp(14), dp(24) + insetH, dp(16) + insetV)
            } else {
                setPadding(dp(16), dp(12), dp(16), dp(14))
            }
        }

        val seekRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        seekBar = SeekBar(this).apply {
            max = 1000
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                    if (fromUser) {
                        val dur = currentDurationMs()
                        if (dur > 0L) {
                            val targetMs = (dur * progress) / 1000L
                            timeText.text = "${formatMs(targetMs)} / ${formatMs(dur)}"
                            showGesturePill("Seek -> ${formatMs(targetMs)}")
                        }
                    }
                }

                override fun onStartTrackingTouch(sb: SeekBar?) {
                    isSeekingBar = true
                    uiHandler.removeCallbacks(hideHudRunnable)
                }

                override fun onStopTrackingTouch(sb: SeekBar?) {
                    isSeekingBar = false
                    val dur = currentDurationMs()
                    if (dur > 0L) {
                        seekToPositionMs((dur * (sb?.progress ?: 0)) / 1000L)
                    }
                    scheduleHudAutoHide()
                }
            })
        }

        timeText = TextView(this).apply {
            text = "00:00 / 00:00"
            setTextColor(Color.parseColor("#E5E7EB"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(10), 0, dp(4), 0)
        }

        seekRow.addView(seekBar, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        seekRow.addView(timeText)

        val controlsScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
        }
        val controlsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, 0)
        }

        val btnRew = makeHudButton("-10s") { seekByMs(-10_000L) }
        btnPlayPause = makeHudButton("Pause") { togglePlayPause() }
        val btnFwd = makeHudButton("+10s") { seekByMs(10_000L) }
        btnAudio = makeHudButton("Audio") { showAudioTrackDialog() }
        btnSub = makeHudButton("Subtitles") { showSubtitleTrackDialog() }
        btnSpeed = makeHudButton("1.0x") { cyclePlaybackSpeed() }
        btnAspect = makeHudButton("Fit") { toggleAspectMode() }
        btnNight = makeHudButton("Night: Off") { cycleNightMode() }
        btnAnime4k = makeHudButton("Anime4K: Off") { toggleAnime4k() }
        btnBuffer = makeHudButton("Buf: 256MB") { cycleSeekBuffer() }
        btnBoost = makeHudButton(if (boostEnabled) "Boost On" else "Boost Off") { toggleBoost() }
        btnSleep = makeHudButton("Sleep: Off") { cycleSleepTimer() }
        btnLock = makeHudButton("Lock") { setControlsLocked(true) }.apply {
            visibility = if (projectorMode) View.GONE else View.VISIBLE
        }
        btnEngine = makeHudButton("Engine") { switchEngine() }

        controlsRow.addView(btnRew)
        controlsRow.addView(btnPlayPause)
        controlsRow.addView(btnFwd)
        controlsRow.addView(btnAudio)
        controlsRow.addView(btnSub)
        controlsRow.addView(btnSpeed)
        controlsRow.addView(btnAspect)
        controlsRow.addView(btnNight)
        controlsRow.addView(btnAnime4k)
        controlsRow.addView(btnBuffer)
        controlsRow.addView(btnBoost)
        controlsRow.addView(btnSleep)
        controlsRow.addView(btnLock)
        controlsRow.addView(btnEngine)
        controlsScroll.addView(controlsRow)

        overlayHud.addView(seekRow)
        overlayHud.addView(controlsScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))

        gesturePill = TextView(this).apply {
            visibility = View.GONE
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            background = makeRoundedDrawable(Color.argb(220, 18, 21, 30), Color.argb(65, 255, 255, 255), 999f, 1f)
            setPadding(dp(18), dp(10), dp(18), dp(10))
        }
        scrubPreviewImage = ImageView(this).apply {
            visibility = View.GONE
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(Color.BLACK)
        }
        val previewParams = FrameLayout.LayoutParams(
            dp(192),
            dp(108),
            Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
        ).apply {
            bottomMargin = dp(116)
        }
        val pillParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        )

        val topHudParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP
        ).apply {
            val m = dp(10)
            setMargins(m, m, m, 0)
        }
        val hudParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        ).apply {
            val m = dp(10)
            setMargins(m, 0, m, m)
        }

        rootLayout.addView(exoView, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        rootLayout.addView(vlcView, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        rootLayout.addView(loadingSpinner, spinnerParams)
        rootLayout.addView(scrubPreviewImage, previewParams)
        rootLayout.addView(gesturePill, pillParams)
        btnSkipPrompt = makeHudButton("Skip Intro ->") {
            if (skipTargetMs >= 0L) {
                seekToPositionMs(skipTargetMs)
            }
            btnSkipPrompt.visibility = View.GONE
            skipTargetMs = -1L
        }.apply {
            visibility = View.GONE
            background = makeRoundedDrawable(Color.parseColor("#E8A95C"), Color.argb(80, 255, 255, 255), 999f, 1f)
            setTextColor(Color.BLACK)
        }
        val skipParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            dp(42),
            Gravity.END or Gravity.BOTTOM
        ).apply {
            bottomMargin = dp(128)
            marginEnd = dp(24)
        }
        btnUnlockOverlay = makeHudButton("Unlock Controls") {
            setControlsLocked(false)
        }.apply {
            visibility = View.GONE
            background = makeRoundedDrawable(Color.argb(220, 20, 24, 34), Color.parseColor("#E8A95C"), 999f, 1.5f)
            setTextColor(Color.WHITE)
        }
        val unlockParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            dp(42),
            Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
        ).apply {
            bottomMargin = dp(28)
        }
        rootLayout.addView(btnSkipPrompt, skipParams)
        rootLayout.addView(btnUnlockOverlay, unlockParams)
        rootLayout.addView(topHud, topHudParams)
        rootLayout.addView(overlayHud, hudParams)

        val scaleDetector = ScaleGestureDetector(this, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                if (projectorMode || isLocked) return false
                val factor = detector.scaleFactor
                if (factor > 1.12f && !isFillAspect) {
                    toggleAspectMode()
                    return true
                } else if (factor < 0.88f && isFillAspect) {
                    toggleAspectMode()
                    return true
                }
                return false
            }
        })

        val gestureDetector = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (isLocked) {
                    btnUnlockOverlay.visibility = View.VISIBLE
                    uiHandler.removeCallbacks(hideUnlockOverlayRunnable)
                    uiHandler.postDelayed(hideUnlockOverlayRunnable, 2500L)
                    return true
                }
                setHudVisible(!hudVisible)
                return true
            }
            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (isLocked) return true
                val width = rootLayout.width.coerceAtLeast(1)
                if (e.x < width * 0.4f) {
                    seekByMs(-10_000L)
                } else if (e.x > width * 0.6f) {
                    seekByMs(10_000L)
                } else {
                    togglePlayPause()
                }
                return true
            }
            override fun onScroll(
                e1: MotionEvent?,
                e2: MotionEvent,
                distanceX: Float,
                distanceY: Float
            ): Boolean {
                if (e1 == null || projectorMode || isLocked) return false
                val dx = e2.x - e1.x
                val dy = e1.y - e2.y
                val width = rootLayout.width.coerceAtLeast(1).toFloat()
                val height = rootLayout.height.coerceAtLeast(1).toFloat()
                if (kotlin.math.abs(dx) > kotlin.math.abs(dy) && kotlin.math.abs(dx) > dp(16)) {
                    if (!gestureSeekActive) {
                        gestureSeekActive = true
                        gestureSeekStartMs = currentPositionMs()
                    }
                    val dur = currentDurationMs()
                    val spanMs = if (dur > 0L) minOf(dur, 180_000L) else 90_000L
                    gestureSeekDeltaMs = ((dx / width) * spanMs).toLong()
                    val targetMs = (gestureSeekStartMs + gestureSeekDeltaMs).let {
                        if (dur > 0L) it.coerceIn(0L, dur) else it.coerceAtLeast(0L)
                    }
                    val sign = if (gestureSeekDeltaMs >= 0L) "+" else "-"
                    showGesturePill("Seek -> ${formatMs(targetMs)} ($sign${kotlin.math.abs(gestureSeekDeltaMs / 1000L)}s)")
                    return true
                }
                if (kotlin.math.abs(dy) <= kotlin.math.abs(dx) || kotlin.math.abs(dy) < dp(12)) return false
                val deltaFraction = dy / (height * 0.65f)
                if (e1.x < width * 0.45f) {
                    if (gestureStartBrightness < 0f) {
                        val cur = window.attributes.screenBrightness
                        gestureStartBrightness = if (cur in 0f..1f) cur else 0.5f
                    }
                    val next = (gestureStartBrightness + deltaFraction).coerceIn(0.05f, 1.0f)
                    val lp = window.attributes
                    lp.screenBrightness = next
                    window.attributes = lp
                    showGesturePill("Brightness ${(next * 100).toInt()}%")
                    return true
                } else if (e1.x > width * 0.55f) {
                    val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
                    val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                    if (gestureStartVolume < 0) {
                        gestureStartVolume = am.getStreamVolume(AudioManager.STREAM_MUSIC)
                    }
                    val nextVol = (gestureStartVolume + (deltaFraction * maxVol).toInt()).coerceIn(0, maxVol)
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, nextVol, 0)
                    val pct = (nextVol * 100) / maxVol
                    showGesturePill("Volume $pct%")
                    return true
                }
                return false
            }
        })
        rootLayout.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
                if (gestureSeekActive) {
                    val dur = currentDurationMs()
                    val targetMs = (gestureSeekStartMs + gestureSeekDeltaMs).let {
                        if (dur > 0L) it.coerceIn(0L, dur) else it.coerceAtLeast(0L)
                    }
                    seekToPositionMs(targetMs)
                    gestureSeekActive = false
                    gestureSeekDeltaMs = 0L
                }
                gestureStartBrightness = -1f
                gestureStartVolume = -1
            }
            scaleDetector.onTouchEvent(event)
            if (!scaleDetector.isInProgress) {
                gestureDetector.onTouchEvent(event)
            }
            true
        }

        if (!projectorMode) {
            ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { _, insets ->
                val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                topHud.setPadding(dp(16) + sys.left, dp(14) + sys.top, dp(16) + sys.right, dp(12))
                overlayHud.setPadding(dp(16) + sys.left, dp(12), dp(16) + sys.right, dp(16) + sys.bottom)
                insets
            }
        }
        setContentView(rootLayout)
        btnPlayPause.requestFocus()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        enterPiPMode()
    }

    fun enterPiPMode() {
        val uiMode = getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        val isTv = uiMode?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
        if (!isTv && !projectorMode && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && ArgusNativePlayerState.status == "playing") {
            try {
                val params = PictureInPictureParams.Builder()
                    .setAspectRatio(Rational(16, 9))
                    .build()
                enterPictureInPictureMode(params)
            } catch (_: Throwable) {
            }
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (isInPictureInPictureMode) {
            setHudVisible(false)
            loadingSpinner.visibility = View.GONE
        } else {
            setHudVisible(true)
        }
    }

    private fun makeRoundedDrawable(
        fillColor: Int,
        strokeColor: Int,
        radiusDp: Float,
        strokeDp: Float = 1f
    ): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(fillColor)
            cornerRadius = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, radiusDp, resources.displayMetrics)
            val strokePx = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, strokeDp, resources.displayMetrics).toInt().coerceAtLeast(1)
            setStroke(strokePx, strokeColor)
        }
    }

    private fun setControlsLocked(locked: Boolean) {
        isLocked = locked
        if (locked) {
            setHudVisible(false)
            btnUnlockOverlay.visibility = View.VISIBLE
            uiHandler.removeCallbacks(hideUnlockOverlayRunnable)
            uiHandler.postDelayed(hideUnlockOverlayRunnable, 2500L)
            showGesturePill("Controls Locked")
        } else {
            uiHandler.removeCallbacks(hideUnlockOverlayRunnable)
            btnUnlockOverlay.visibility = View.GONE
            setHudVisible(true)
            showGesturePill("Controls Unlocked")
        }
    }

    private fun cycleSleepTimer() {
        sleepTimerMinutes = when (sleepTimerMinutes) {
            0 -> 15
            15 -> 30
            30 -> 45
            45 -> 60
            else -> 0
        }
        uiHandler.removeCallbacks(sleepTimerRunnable)
        if (sleepTimerMinutes > 0) {
            btnSleep.text = "Sleep: ${sleepTimerMinutes}m"
            uiHandler.postDelayed(sleepTimerRunnable, sleepTimerMinutes * 60_000L)
            showGesturePill("Sleep Timer: ${sleepTimerMinutes}m")
        } else {
            btnSleep.text = "Sleep: Off"
            showGesturePill("Sleep Timer: Off")
        }
    }

    private fun toggleOrientation() {
        isLandscapeLocked = !isLandscapeLocked
        requestedOrientation = if (isLandscapeLocked) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        }
        btnRotate.text = if (isLandscapeLocked) "Rotate" else "Landscape"
        showGesturePill(if (isLandscapeLocked) "Landscape" else "Portrait")
    }

    private fun makeHudButton(label: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            isFocusable = true
            isFocusableInTouchMode = true
            setTextColor(Color.WHITE)
            background = makeRoundedDrawable(Color.argb(150, 44, 49, 62), Color.argb(45, 255, 255, 255), 999f, 1f)
            setPadding(dp(12), dp(4), dp(12), dp(4))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(36))
            lp.setMargins(dp(4), 0, dp(4), 0)
            layoutParams = lp
            setOnFocusChangeListener { v, hasFocus ->
                v.background = if (hasFocus) {
                    makeRoundedDrawable(Color.parseColor("#E8A95C"), Color.WHITE, 999f, 1.5f)
                } else {
                    makeRoundedDrawable(Color.argb(150, 44, 49, 62), Color.argb(45, 255, 255, 255), 999f, 1f)
                }
                (v as? Button)?.setTextColor(if (hasFocus) Color.BLACK else Color.WHITE)
                if (hasFocus) scheduleHudAutoHide()
            }
            setOnClickListener {
                scheduleHudAutoHide()
                onClick()
            }
        }
    }

    private fun startConfiguredEngine(startPosMs: Long) {
        if (streamUrl.isBlank()) {
            ArgusNativePlayerState.status = "error"
            ArgusNativePlayerState.errorMessage = "Empty playback URL"
            ArgusNativePlayerState.notifyWebView()
            finish()
            return
        }

        loadingSpinner.visibility = View.VISIBLE
        if (activeEngine == "libvlc") {
            startLibVlc(startPosMs)
        } else {
            startExoPlayer(startPosMs)
        }
        updateEngineBadge()
    }

    private fun startExoPlayer(startPosMs: Long) {
        activeEngine = "exoplayer"
        ArgusNativePlayerState.activeEngine = "exoplayer"
        ArgusNativePlayerState.status = "loading"
        vlcView.visibility = View.GONE
        exoView.visibility = View.VISIBLE

        val ua = headersMap["User-Agent"] ?: headersMap["user-agent"] ?: "Argus-AndroidTV/3.18"
        val httpFactory = DefaultHttpDataSource.Factory()
            .setUserAgent(ua)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(18_000)
        if (headersMap.isNotEmpty()) {
            httpFactory.setDefaultRequestProperties(headersMap)
        }
        val upstreamFactory = DefaultDataSource.Factory(this, httpFactory)
        val mediaSourceDataFactory: androidx.media3.datasource.DataSource.Factory = if (seekBufferMb > 0) {
            val cacheDir = File(cacheDir, "argus_seek_cache")
            if (simpleCache == null) {
                simpleCache = SimpleCache(
                    cacheDir,
                    LeastRecentlyUsedCacheEvictor(seekBufferMb.toLong() * 1024L * 1024L),
                    StandaloneDatabaseProvider(this)
                )
            }
            CacheDataSource.Factory()
                .setCache(simpleCache!!)
                .setUpstreamDataSourceFactory(upstreamFactory)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        } else {
            upstreamFactory
        }

        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                if (lowRamMode) 10_000 else 15_000,
                if (lowRamMode) 25_000 else 45_000,
                1500,
                3000
            )
            .build()

        val renderersFactory = DefaultRenderersFactory(this)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)
            .setEnableDecoderFallback(true)

        val trackSelector = DefaultTrackSelector(this).apply {
            val b = buildUponParameters()
                .setTunnelingEnabled(projectorMode || isTvDevice())
            if (preferredAudioLang.isNotBlank()) b.setPreferredAudioLanguage(preferredAudioLang)
            if (preferredSubLang.isNotBlank()) b.setPreferredTextLanguage(preferredSubLang)
            parameters = b.build()
        }

        val player = ExoPlayer.Builder(this, renderersFactory)
            .setTrackSelector(trackSelector)
            .setMediaSourceFactory(DefaultMediaSourceFactory(mediaSourceDataFactory))
            .setLoadControl(loadControl)
            .build()

        player.setAudioAttributes(
            Media3AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                .build(),
            true
        )

        val itemBuilder = MediaItem.Builder().setUri(Uri.parse(streamUrl))
        if (subtitleUrl.isNotBlank()) {
            val subMime = guessSubtitleMime(subtitleUrl)
            itemBuilder.setSubtitleConfigurations(
                listOf(
                    MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
                        .setMimeType(subMime)
                        .setLanguage("und")
                        .setLabel("External Subtitle")
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .build()
                )
            )
        }

        player.setMediaItem(itemBuilder.build())
        if (startPosMs > 0L) player.seekTo(startPosMs)

        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                when (playbackState) {
                    Player.STATE_BUFFERING -> {
                        loadingSpinner.visibility = View.VISIBLE
                        ArgusNativePlayerState.status = "loading"
                    }
                    Player.STATE_READY -> {
                        loadingSpinner.visibility = View.GONE
                        applyExoLoudnessBoost(player.audioSessionId)
                        syncExoTracks(player)
                        if (autoFrameRateEnabled) {
                            val fps = player.videoFormat?.frameRate ?: 0f
                            if (fps > 1f) applyPreferredDisplayMode(fps)
                        }
                        ArgusNativePlayerState.status = if (player.isPlaying) "playing" else "paused"
                    }
                    Player.STATE_ENDED -> {
                        loadingSpinner.visibility = View.GONE
                        ArgusNativePlayerState.status = "ended"
                        ArgusNativePlayerState.positionMs = player.duration.coerceAtLeast(0L)
                        ArgusNativePlayerState.notifyWebView()
                    }
                }
                syncProgressUi()
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                btnPlayPause.text = if (isPlaying) "Pause" else "Play"
                if (player.playbackState == Player.STATE_READY) {
                    ArgusNativePlayerState.status = if (isPlaying) "playing" else "paused"
                    ArgusNativePlayerState.notifyWebView()
                }
            }

            override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                syncExoTracks(player)
            }

            override fun onPlayerError(error: PlaybackException) {
                if (!fallbackAttempted) {
                    fallbackAttempted = true
                    showGesturePill("Switching to LibVLC (DV7/Codec fallback)")
                    val resumeMs = player.currentPosition.coerceAtLeast(pendingStartMs)
                    releaseExoOnly()
                    startLibVlc(resumeMs)
                    return
                }
                loadingSpinner.visibility = View.GONE
                ArgusNativePlayerState.status = "error"
                ArgusNativePlayerState.errorMessage = error.message ?: "ExoPlayer error (${error.errorCodeName})"
                ArgusNativePlayerState.notifyWebView()
            }
        })

        exoPlayer = player
        exoView.player = player
        player.prepare()
        player.play()
        updateEngineBadge()
    }

    private fun startLibVlc(startPosMs: Long) {
        activeEngine = "libvlc"
        ArgusNativePlayerState.activeEngine = "libvlc"
        ArgusNativePlayerState.status = "loading"
        exoView.visibility = View.GONE
        vlcView.visibility = View.VISIBLE

        val options = ArrayList<String>().apply {
            add("--no-drop-late-frames")
            add("--no-skip-frames")
            add("--avcodec-hw=any")
            if (passthroughEnabled) add("--spdif")
            add("--network-caching=" + if (lowRamMode) "2000" else "3000")
            if (projectorMode && highContrastSubs) {
                add("--freetype-color=16775399") // Warm amber #FFF8E7
                add("--freetype-outline-thickness=4")
                add("--sub-text-scale=110")
            } else {
                val scalePct = ((subFontSize / 46f) * 100f).toInt().coerceIn(70, 160)
                add("--sub-text-scale=$scalePct")
            }
            if (projectorMode && (contrastBoost != 0 || gammaLift != 0)) {
                val cVal = (1.0f + contrastBoost / 50f).coerceIn(0.75f, 1.6f)
                val gVal = (1.0f + gammaLift / 20f).coerceIn(0.8f, 1.8f)
                add("--video-filter=adjust")
                add(String.format(Locale.US, "--contrast=%.2f", cVal))
                add(String.format(Locale.US, "--gamma=%.2f", gVal))
            }
            val fontArg = customSubFontPath ?: subFontFamily.takeIf { it.isNotBlank() }
            if (!fontArg.isNullOrBlank()) {
                add("--freetype-font=$fontArg")
            }
            val ua = headersMap["User-Agent"] ?: headersMap["user-agent"]
            if (!ua.isNullOrBlank()) {
                add("--http-user-agent=$ua")
            }
            val ref = headersMap["Referer"] ?: headersMap["referer"]
            if (!ref.isNullOrBlank()) {
                add("--http-referrer=$ref")
            }
        }

        val vlc = LibVLC(this, options)
        val mp = MediaPlayer(vlc)
        libVlc = vlc
        vlcPlayer = mp

        mp.attachViews(vlcView, null, true, false)
        mp.setVolume(if (boostEnabled) 160 else 100)

        mp.setEventListener { event ->
            uiHandler.post {
                when (event.type) {
                    MediaPlayer.Event.Opening -> {
                        loadingSpinner.visibility = View.VISIBLE
                        ArgusNativePlayerState.status = "loading"
                    }
                    MediaPlayer.Event.Buffering -> {
                        if (event.buffering >= 99.5f) {
                            loadingSpinner.visibility = View.GONE
                        }
                    }
                    MediaPlayer.Event.Playing -> {
                        loadingSpinner.visibility = View.GONE
                        btnPlayPause.text = "Pause"
                        ArgusNativePlayerState.status = "playing"
                        syncVlcTracks(mp)
                        val vt = mp.currentVideoTrack
                        if (vt != null) {
                            vlcVideoWidth = vt.width
                            vlcVideoHeight = vt.height
                            if (vt.frameRateDen > 0 && vt.frameRateNum > 0) {
                                val fps = vt.frameRateNum.toFloat() / vt.frameRateDen.toFloat()
                                if (fps in 10f..120f) {
                                    vlcVideoFps = fps
                                    if (autoFrameRateEnabled) applyPreferredDisplayMode(fps)
                                }
                            }
                        }
                        ArgusNativePlayerState.notifyWebView()
                    }
                    MediaPlayer.Event.Paused -> {
                        btnPlayPause.text = "Play"
                        ArgusNativePlayerState.status = "paused"
                        ArgusNativePlayerState.notifyWebView()
                    }
                    MediaPlayer.Event.EndReached -> {
                        loadingSpinner.visibility = View.GONE
                        ArgusNativePlayerState.status = "ended"
                        ArgusNativePlayerState.positionMs = ArgusNativePlayerState.durationMs
                        ArgusNativePlayerState.notifyWebView()
                    }
                    MediaPlayer.Event.EncounteredError -> {
                        loadingSpinner.visibility = View.GONE
                        ArgusNativePlayerState.status = "error"
                        ArgusNativePlayerState.errorMessage = "LibVLC could not open stream"
                        ArgusNativePlayerState.notifyWebView()
                    }
                    MediaPlayer.Event.TimeChanged -> {
                        ArgusNativePlayerState.positionMs = event.timeChanged.coerceAtLeast(0L)
                    }
                    MediaPlayer.Event.LengthChanged -> {
                        ArgusNativePlayerState.durationMs = event.lengthChanged.coerceAtLeast(0L)
                    }
                }
            }
        }

        val media = Media(vlc, Uri.parse(streamUrl)).apply {
            setHWDecoderEnabled(true, false)
            addOption(":network-caching=" + if (lowRamMode) "2000" else "3000")
            if (anime4kEnabled) {
                addOption(":video-filter=sharpen")
                addOption(":sharpen-sigma=0.35")
            }
            if (startPosMs > 0L) {
                addOption(":start-time=${startPosMs / 1000L}")
            }
        }
        mp.media = media
        media.release()

        if (subtitleUrl.isNotBlank()) {
            try {
                mp.addSlave(IMedia.Slave.Type.Subtitle, Uri.parse(subtitleUrl), true)
            } catch (_: Throwable) {
            }
        }
        mp.play()
        applyEffectiveAudioGain()
        updateEngineBadge()
    }

    private fun nightGainMb(): Int {
        return when (nightModeLevel) {
            1 -> 600
            2 -> 1000
            3 -> 1500
            else -> 0
        }
    }

    private fun effectiveExoGainMb(): Int {
        val boostMb = if (boostEnabled) 600 else 0
        return maxOf(boostMb, nightGainMb())
    }

    private fun effectiveVlcVolume(): Int {
        val nightVol = when (nightModeLevel) {
            1 -> 125
            2 -> 145
            3 -> 170
            else -> 100
        }
        val boostVol = if (boostEnabled) 160 else 100
        return maxOf(boostVol, nightVol)
    }

    private fun applyEffectiveAudioGain() {
        if (activeEngine == "libvlc") {
            vlcPlayer?.setVolume(effectiveVlcVolume())
        } else {
            val gain = effectiveExoGainMb()
            try {
                loudnessEnhancer?.setTargetGain(gain)
                loudnessEnhancer?.enabled = gain > 0
            } catch (_: Throwable) {
            }
        }
    }

    private fun applyExoLoudnessBoost(audioSessionId: Int) {
        if (audioSessionId == 0) return
        try {
            loudnessEnhancer?.release()
            val gain = effectiveExoGainMb()
            loudnessEnhancer = LoudnessEnhancer(audioSessionId).apply {
                setTargetGain(gain)
                enabled = gain > 0
            }
        } catch (_: Throwable) {
            loudnessEnhancer = null
        }
    }

    private fun toggleBoost() {
        boostEnabled = !boostEnabled
        ArgusNativePlayerState.volumeBoostEnabled = boostEnabled
        btnBoost.text = if (boostEnabled) "Boost On" else "Boost Off"
        applyEffectiveAudioGain()
    }

    private fun cycleNightMode() {
        nightModeLevel = (nightModeLevel + 1) % 4
        val label = when (nightModeLevel) {
            1 -> "Night: Light"
            2 -> "Night: Med"
            3 -> "Night: Strong"
            else -> "Night: Off"
        }
        btnNight.text = label
        applyEffectiveAudioGain()
        val pill = when (nightModeLevel) {
            1 -> "Night Mode: Light (+6 dB)"
            2 -> "Night Mode: Medium (+10 dB)"
            3 -> "Night Mode: Strong (+15 dB)"
            else -> "Night Mode: Off"
        }
        showGesturePill(pill)
    }

    private fun toggleAnime4k() {
        anime4kEnabled = !anime4kEnabled
        btnAnime4k.text = if (anime4kEnabled) "Anime4K: On" else "Anime4K: Off"
        if (activeEngine == "libvlc") {
            val resumeMs = currentPositionMs()
            releasePlayers()
            startLibVlc(resumeMs)
            showGesturePill(if (anime4kEnabled) "Anime4K Sharpener: On" else "Anime4K Sharpener: Off")
        } else {
            showGesturePill(if (anime4kEnabled) "Anime4K: On (Switch to LibVLC for shader)" else "Anime4K: Off")
        }
    }

    private fun switchEngine() {
        val resumeMs = currentPositionMs()
        releasePlayers()
        fallbackAttempted = true
        activeEngine = if (activeEngine == "exoplayer") "libvlc" else "exoplayer"
        startConfiguredEngine(resumeMs)
    }

    private fun updateEngineBadge() {
        engineBadge.text = if (activeEngine == "libvlc") "LIBVLC NATIVE" else "MEDIA3 EXOPLAYER"
    }

    private fun syncExoTracks(player: ExoPlayer) {
        val audioArr = JSONArray()
        val subArr = JSONArray()
        for ((gIdx, group) in player.currentTracks.groups.withIndex()) {
            if (group.type == C.TRACK_TYPE_AUDIO) {
                for (tIdx in 0 until group.length) {
                    val fmt = group.getTrackFormat(tIdx)
                    val label = listOfNotNull(fmt.label, fmt.language, fmt.sampleMimeType)
                        .filter { it.isNotBlank() }
                        .joinToString(" · ")
                        .ifBlank { "Audio #${tIdx + 1}" }
                    val item = JSONObject().apply {
                        put("id", "$gIdx:$tIdx")
                        put("label", label)
                        put("lang", fmt.language ?: "")
                        put("selected", group.isTrackSelected(tIdx))
                    }
                    if (group.isTrackSelected(tIdx)) {
                        ArgusNativePlayerState.currentAudioTrackId = "$gIdx:$tIdx"
                    }
                    audioArr.put(item)
                }
            } else if (group.type == C.TRACK_TYPE_TEXT) {
                for (tIdx in 0 until group.length) {
                    val fmt = group.getTrackFormat(tIdx)
                    val label = listOfNotNull(fmt.label, fmt.language)
                        .filter { it.isNotBlank() }
                        .joinToString(" · ")
                        .ifBlank { "Subtitle #${tIdx + 1}" }
                    val item = JSONObject().apply {
                        put("id", "$gIdx:$tIdx")
                        put("label", label)
                        put("lang", fmt.language ?: "")
                        put("selected", group.isTrackSelected(tIdx))
                    }
                    if (group.isTrackSelected(tIdx)) {
                        ArgusNativePlayerState.currentSubtitleTrackId = "$gIdx:$tIdx"
                    }
                    subArr.put(item)
                }
            }
        }
        ArgusNativePlayerState.audioTracksJson = audioArr.toString()
        ArgusNativePlayerState.subtitleTracksJson = subArr.toString()
    }

    private fun syncVlcTracks(mp: MediaPlayer) {
        val audioArr = JSONArray()
        val currentAudio = mp.audioTrack
        mp.audioTracks?.forEach { t ->
            if (t.id >= 0) {
                audioArr.put(JSONObject().apply {
                    put("id", t.id.toString())
                    put("label", t.name ?: "Audio ${t.id}")
                    put("selected", t.id == currentAudio)
                })
            }
        }
        val subArr = JSONArray()
        val currentSub = mp.spuTrack
        mp.spuTracks?.forEach { t ->
            if (t.id >= 0) {
                subArr.put(JSONObject().apply {
                    put("id", t.id.toString())
                    put("label", t.name ?: "Subtitle ${t.id}")
                    put("selected", t.id == currentSub)
                })
            }
        }
        ArgusNativePlayerState.currentAudioTrackId = currentAudio.toString()
        ArgusNativePlayerState.currentSubtitleTrackId = currentSub.toString()
        ArgusNativePlayerState.audioTracksJson = audioArr.toString()
        ArgusNativePlayerState.subtitleTracksJson = subArr.toString()
    }

    private fun showAudioTrackDialog() {
        val arr = JSONArray(ArgusNativePlayerState.audioTracksJson)
        val syncCount = if (activeEngine == "libvlc") 3 else 0
        val total = arr.length() + 1 + syncCount
        val labels = Array(total) { i ->
            when {
                i < arr.length() -> arr.getJSONObject(i).optString("label", "Track ${i + 1}")
                i == arr.length() -> "Video-Only (Disable Audio)"
                i == arr.length() + 1 -> "Audio Sync: -250ms (currently ${audioDelayMs}ms)"
                i == arr.length() + 2 -> "Audio Sync: +250ms (currently ${audioDelayMs}ms)"
                else -> "Audio Sync: Reset (0ms)"
            }
        }
        val ids = Array(total) { i ->
            if (i < arr.length()) arr.getJSONObject(i).optString("id", "") else ""
        }
        AlertDialog.Builder(this)
            .setTitle("Audio Track")
            .setItems(labels) { _, which ->
                when {
                    which < arr.length() -> selectAudioTrack(ids[which])
                    which == arr.length() -> disableAudioTrack()
                    which == arr.length() + 1 -> adjustAudioDelay(-250L)
                    which == arr.length() + 2 -> adjustAudioDelay(250L)
                    else -> adjustAudioDelay(-audioDelayMs)
                }
            }
            .setOnDismissListener { applyImmersiveFullscreen() }
            .show()
    }

    private fun disableAudioTrack() {
        if (activeEngine == "libvlc") {
            vlcPlayer?.setAudioTrack(-1)
            syncVlcTracks(vlcPlayer ?: return)
        } else {
            val player = exoPlayer ?: return
            player.trackSelectionParameters = player.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                .build()
        }
        showGesturePill("Audio: Off (Video-Only)")
    }

    private fun adjustAudioDelay(deltaMs: Long) {
        setAudioDelayMs(audioDelayMs + deltaMs)
    }

    fun setAudioDelayMs(delayMs: Long) {
        audioDelayMs = delayMs
        if (activeEngine == "libvlc") {
            vlcPlayer?.setAudioDelay(audioDelayMs * 1000L)
        }
        showGesturePill("Audio Sync: ${if (audioDelayMs >= 0) "+" else ""}${audioDelayMs}ms")
    }

    private fun showSubtitleTrackDialog() {
        val arr = JSONArray(ArgusNativePlayerState.subtitleTracksJson)
        val extraCount = if (activeEngine == "libvlc") 3 else 0
        val total = 1 + arr.length() + extraCount
        val labels = Array(total) { i ->
            when {
                i == 0 -> "Off"
                i <= arr.length() -> arr.getJSONObject(i - 1).optString("label", "Subtitle $i")
                i == arr.length() + 1 -> "Sync: -250ms (currently ${subtitleDelayMs}ms)"
                i == arr.length() + 2 -> "Sync: +250ms (currently ${subtitleDelayMs}ms)"
                else -> "Sync: Reset (0ms)"
            }
        }
        val ids = Array(total) { i ->
            if (i in 1..arr.length()) arr.getJSONObject(i - 1).optString("id", "") else ""
        }
        AlertDialog.Builder(this)
            .setTitle("Subtitles")
            .setItems(labels) { _, which ->
                when {
                    which == 0 -> selectSubtitleTrack(null)
                    which <= arr.length() -> selectSubtitleTrack(ids[which].takeIf { it.isNotEmpty() })
                    which == arr.length() + 1 -> adjustSubtitleDelay(-250L)
                    which == arr.length() + 2 -> adjustSubtitleDelay(250L)
                    else -> adjustSubtitleDelay(-subtitleDelayMs)
                }
            }
            .setOnDismissListener { applyImmersiveFullscreen() }
            .show()
    }

    private fun adjustSubtitleDelay(deltaMs: Long) {
        setSubtitleDelayMs(subtitleDelayMs + deltaMs)
    }

    fun setSubtitleDelayMs(delayMs: Long) {
        subtitleDelayMs = delayMs
        if (activeEngine == "libvlc") {
            vlcPlayer?.setSpuDelay(subtitleDelayMs * 1000L)
        }
        showGesturePill("Sub Sync: ${if (subtitleDelayMs >= 0) "+" else ""}${subtitleDelayMs}ms")
    }

    private fun cyclePlaybackSpeed() {
        currentSpeedIndex = (currentSpeedIndex + 1) % speedPresets.size
        val rate = speedPresets[currentSpeedIndex]
        setPlaybackRate(rate)
        btnSpeed.text = "${rate}x"
        showGesturePill("Speed ${rate}x")
    }

    private fun toggleAspectMode() {
        isFillAspect = !isFillAspect
        btnAspect.text = if (isFillAspect) "Fill" else "Fit"
        exoView.resizeMode = if (isFillAspect) {
            AspectRatioFrameLayout.RESIZE_MODE_ZOOM
        } else {
            AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
        if (activeEngine == "libvlc") {
            vlcPlayer?.scale = if (isFillAspect) 1.0f else 0f
        }
        showGesturePill(if (isFillAspect) "Aspect: Fill" else "Aspect: Fit")
    }

    private fun showStreamInfoDialog() {
        val speed = speedPresets[currentSpeedIndex]
        val aspect = if (isFillAspect) "Fill / Zoom" else "Fit"
        val engineLabel = if (activeEngine == "libvlc") "LibVLC Native" else "Media3 ExoPlayer"
        val vf = exoPlayer?.videoFormat
        val af = exoPlayer?.audioFormat
        val fps = vf?.frameRate?.takeIf { it > 1f } ?: vlcVideoFps.takeIf { it > 1f }
        val info = buildString {
            appendLine("Title: $streamTitle")
            appendLine("Engine: $engineLabel")
            appendLine("Speed: ${speed}x · Aspect: $aspect")
            if (vf != null && vf.width > 0 && vf.height > 0) {
                appendLine("Video: ${vf.width}x${vf.height} (${vf.sampleMimeType ?: "unknown"})")
            } else if (vlcVideoWidth > 0 && vlcVideoHeight > 0) {
                appendLine("Video: ${vlcVideoWidth}x${vlcVideoHeight} (LibVLC)")
            }
            if (af != null) {
                appendLine("Audio: ${af.sampleMimeType ?: "unknown"} · ${af.channelCount}ch ${if (passthroughEnabled) "(Passthrough)" else ""}")
            }
            if (fps != null) {
                appendLine("Video FPS: ${String.format(Locale.US, "%.3f", fps)} Hz (Auto-FPS)")
            }
            if (projectorMode) {
                appendLine("Projector: Wall=$wallColorTint · Inset=${keystoneOverscanPct}% · Contrast=+$contrastBoost · Gamma=+$gammaLift")
            }
            appendLine("Buffer: ${ArgusNativePlayerState.bufferedMs / 1000L}s · Cache: ${seekBufferMb}MB")
            appendLine("Night Mode: Level $nightModeLevel · Boost: ${if (boostEnabled) "On" else "Off"}")
            appendLine("Anime4K Sharpener: ${if (anime4kEnabled) "On" else "Off"}")
            appendLine("DV7 / HDR Fallback: ${if (dvFallbackEnabled) "On" else "Off"}")
            if (subFontFamily.isNotBlank()) {
                appendLine("Subtitle Font: $subFontFamily (${subFontSize}px)")
            }
            if (activeEngine == "libvlc") {
                appendLine("Sub Sync: ${subtitleDelayMs}ms · Audio Sync: ${audioDelayMs}ms")
            }
            appendLine("URL: ${streamUrl.take(120)}${if (streamUrl.length > 120) "..." else ""}")
        }
        AlertDialog.Builder(this)
            .setTitle("Stream Info")
            .setMessage(info.trim())
            .setPositiveButton("OK", null)
            .setOnDismissListener { applyImmersiveFullscreen() }
            .show()
    }

    private fun applyPreferredDisplayMode(videoFps: Float) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            @Suppress("DEPRECATION")
            val disp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) display else windowManager.defaultDisplay
            val modes = disp?.supportedModes ?: return
            val curMode = disp.mode
            val best = modes
                .filter { it.physicalWidth == curMode.physicalWidth && it.physicalHeight == curMode.physicalHeight }
                .minByOrNull { mode ->
                    val ratio = mode.refreshRate / videoFps
                    val nearestMult = kotlin.math.round(ratio).coerceAtLeast(1f)
                    kotlin.math.abs(mode.refreshRate - videoFps * nearestMult)
                } ?: return
            if (best.modeId != curMode.modeId) {
                val lp = window.attributes
                lp.preferredDisplayModeId = best.modeId
                window.attributes = lp
            }
        } catch (_: Throwable) {
        }
    }

    private fun showGesturePill(text: String) {
        gesturePill.text = text
        gesturePill.visibility = View.VISIBLE
        uiHandler.removeCallbacks(hideGesturePillRunnable)
        uiHandler.postDelayed(hideGesturePillRunnable, 1200L)
    }

    fun updateScrubPreviewBase64(base64Png: String) {
        if (base64Png.isBlank()) {
            scrubPreviewImage.visibility = View.GONE
            return
        }
        try {
            val clean = base64Png.substringAfter(",", base64Png)
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return
            scrubPreviewImage.setImageBitmap(bmp)
            scrubPreviewImage.visibility = View.VISIBLE
            uiHandler.removeCallbacks(hideGesturePillRunnable)
            uiHandler.postDelayed({
                gesturePill.visibility = View.GONE
                scrubPreviewImage.visibility = View.GONE
            }, 1500L)
        } catch (_: Throwable) {
        }
    }

    fun selectAudioTrack(trackId: String) {
        if (activeEngine == "libvlc") {
            trackId.toIntOrNull()?.let { vlcPlayer?.setAudioTrack(it) }
            syncVlcTracks(vlcPlayer ?: return)
            return
        }
        val player = exoPlayer ?: return
        val parts = trackId.split(":")
        val gIdx = parts.getOrNull(0)?.toIntOrNull() ?: return
        val tIdx = parts.getOrNull(1)?.toIntOrNull() ?: return
        val group = player.currentTracks.groups.getOrNull(gIdx) ?: return
        player.trackSelectionParameters = player.trackSelectionParameters
            .buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
            .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, listOf(tIdx)))
            .build()
    }

    fun selectSubtitleTrack(trackId: String?) {
        if (activeEngine == "libvlc") {
            vlcPlayer?.setSpuTrack(trackId?.toIntOrNull() ?: -1)
            syncVlcTracks(vlcPlayer ?: return)
            return
        }
        val player = exoPlayer ?: return
        val builder = player.trackSelectionParameters.buildUpon()
        if (trackId.isNullOrBlank()) {
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        } else {
            val parts = trackId.split(":")
            val gIdx = parts.getOrNull(0)?.toIntOrNull() ?: return
            val tIdx = parts.getOrNull(1)?.toIntOrNull() ?: return
            val group = player.currentTracks.groups.getOrNull(gIdx) ?: return
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            builder.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, listOf(tIdx)))
        }
        player.trackSelectionParameters = builder.build()
    }

    fun addExternalSubtitleUrl(url: String) {
        if (url.isBlank()) return
        subtitleUrl = url
        if (activeEngine == "libvlc") {
            uiHandler.post {
                try {
                    vlcPlayer?.addSlave(IMedia.Slave.Type.Subtitle, Uri.parse(url), true)
                } catch (_: Throwable) {
                }
            }
        } else {
            val pos = currentPositionMs()
            uiHandler.post {
                releaseExoOnly()
                startExoPlayer(pos)
            }
        }
    }

    fun togglePlayPause() {
        if (activeEngine == "libvlc") {
            val mp = vlcPlayer ?: return
            if (mp.isPlaying) mp.pause() else mp.play()
        } else {
            val p = exoPlayer ?: return
            if (p.isPlaying) p.pause() else p.play()
        }
        setHudVisible(true)
    }

    fun pausePlayback() {
        if (activeEngine == "libvlc") vlcPlayer?.pause() else exoPlayer?.pause()
    }

    fun resumePlayback() {
        if (activeEngine == "libvlc") vlcPlayer?.play() else exoPlayer?.play()
    }

    fun seekToPositionMs(targetMs: Long) {
        val safeMs = targetMs.coerceAtLeast(0L)
        if (activeEngine == "libvlc") {
            vlcPlayer?.setTime(safeMs)
        } else {
            exoPlayer?.seekTo(safeMs)
        }
        ArgusNativePlayerState.positionMs = safeMs
        syncProgressUi()
    }

    fun setPlaybackRate(rate: Float) {
        val clamped = rate.coerceIn(0.25f, 3.0f)
        ArgusNativePlayerState.playbackRate = clamped
        if (activeEngine == "libvlc") {
            vlcPlayer?.setRate(clamped)
        } else {
            exoPlayer?.playbackParameters = PlaybackParameters(clamped)
        }
    }

    fun setPlayerVolume(volume: Float) {
        val clamped = volume.coerceIn(0f, 1f)
        if (activeEngine == "libvlc") {
            val maxVol = if (boostEnabled) 160 else 100
            vlcPlayer?.setVolume((clamped * maxVol).toInt())
        } else {
            exoPlayer?.volume = clamped
        }
    }

    fun setPlayerMuted(muted: Boolean) {
        if (activeEngine == "libvlc") {
            vlcPlayer?.setVolume(if (muted) 0 else if (boostEnabled) 160 else 100)
        } else {
            exoPlayer?.volume = if (muted) 0f else 1f
        }
    }

    private fun seekByMs(deltaMs: Long) {
        seekToPositionMs(currentPositionMs() + deltaMs)
        setHudVisible(true)
    }

    private fun currentPositionMs(): Long {
        return if (activeEngine == "libvlc") {
            (vlcPlayer?.time ?: 0L).coerceAtLeast(0L)
        } else {
            (exoPlayer?.currentPosition ?: 0L).coerceAtLeast(0L)
        }
    }

    private fun currentDurationMs(): Long {
        val dur = if (activeEngine == "libvlc") {
            vlcPlayer?.length ?: 0L
        } else {
            val d = exoPlayer?.duration ?: C.TIME_UNSET
            if (d == C.TIME_UNSET) 0L else d
        }
        return dur.coerceAtLeast(0L)
    }

    private fun syncProgressUi() {
        clockText.text = java.text.SimpleDateFormat("HH:mm", Locale.getDefault()).format(java.util.Date())
        val pos = currentPositionMs()
        val dur = currentDurationMs()
        ArgusNativePlayerState.positionMs = pos
        ArgusNativePlayerState.durationMs = dur
        if (activeEngine == "exoplayer") {
            ArgusNativePlayerState.bufferedMs = (exoPlayer?.bufferedPosition ?: 0L).coerceAtLeast(0L)
        }
        if (!isSeekingBar) {
            if (dur > 0L) {
                seekBar.progress = ((pos * 1000L) / dur).toInt().coerceIn(0, 1000)
            }
            timeText.text = "${formatMs(pos)} / ${formatMs(dur)}"
        }
        ArgusNativePlayerState.notifyWebView()
    }

    private fun isTvDevice(): Boolean {
        val uiMode = getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        return uiMode?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
    }

    fun showSkipPrompt(label: String, targetMs: Long) {
        if (targetMs < 0L || label.isBlank()) {
            btnSkipPrompt.visibility = View.GONE
            skipTargetMs = -1L
            return
        }
        skipTargetMs = targetMs
        btnSkipPrompt.text = label
        btnSkipPrompt.alpha = 0f
        btnSkipPrompt.visibility = View.VISIBLE
        btnSkipPrompt.animate().alpha(1f).setDuration(180L).start()
        btnSkipPrompt.requestFocus()
    }

    private fun setHudVisible(show: Boolean) {
        hudVisible = show
        if (show) {
            topHud.animate().cancel()
            overlayHud.animate().cancel()
            if (topHud.visibility != View.VISIBLE) {
                topHud.alpha = 0f
                topHud.visibility = View.VISIBLE
            }
            if (overlayHud.visibility != View.VISIBLE) {
                overlayHud.alpha = 0f
                overlayHud.visibility = View.VISIBLE
            }
            topHud.animate().alpha(1f).setDuration(180L).start()
            overlayHud.animate().alpha(1f).setDuration(180L).start()
            scheduleHudAutoHide()
        } else {
            uiHandler.removeCallbacks(hideHudRunnable)
            topHud.animate().alpha(0f).setDuration(180L).withEndAction {
                if (!hudVisible) topHud.visibility = View.GONE
            }.start()
            overlayHud.animate().alpha(0f).setDuration(180L).withEndAction {
                if (!hudVisible) overlayHud.visibility = View.GONE
            }.start()
        }
    }

    private fun scheduleHudAutoHide() {
        uiHandler.removeCallbacks(hideHudRunnable)
        uiHandler.postDelayed(hideHudRunnable, 5000L)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_SPACE -> {
                    togglePlayPause()
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY -> {
                    resumePlayback()
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    pausePlayback()
                    return true
                }
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER -> {
                    if (!hudVisible) {
                        togglePlayPause()
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_MEDIA_REWIND -> {
                    if (!hudVisible) {
                        seekByMs(-10_000L)
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_RIGHT,
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                    if (!hudVisible) {
                        seekByMs(10_000L)
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_MENU,
                KeyEvent.KEYCODE_INFO -> {
                    if (!hudVisible) {
                        setHudVisible(true)
                        btnPlayPause.requestFocus()
                        return true
                    }
                }
                KeyEvent.KEYCODE_BACK -> {
                    if (hudVisible) {
                        setHudVisible(false)
                    } else {
                        finishPlayback()
                    }
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    fun finishPlayback() {
        ArgusNativePlayerState.positionMs = currentPositionMs()
        ArgusNativePlayerState.durationMs = currentDurationMs()
        if (ArgusNativePlayerState.status == "playing" || ArgusNativePlayerState.status == "loading") {
            ArgusNativePlayerState.status = "paused"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val lp = window.attributes
                if (lp.preferredDisplayModeId != 0) {
                    lp.preferredDisplayModeId = 0
                    window.attributes = lp
                }
            } catch (_: Throwable) {
            }
        }
        ArgusNativePlayerState.notifyWebView()
        finish()
    }

    private fun cycleSeekBuffer() {
        seekBufferMb = when (seekBufferMb) {
            256 -> 512
            512 -> 0
            else -> 256
        }
        btnBuffer.text = if (seekBufferMb > 0) "Buf: ${seekBufferMb}MB" else "Buf: Off"
        showGesturePill(if (seekBufferMb > 0) "Seek Buffer: ${seekBufferMb} MB" else "Seek Buffer: Off")
    }

    private fun releaseExoOnly() {
        try {
            loudnessEnhancer?.release()
        } catch (_: Throwable) {
        }
        loudnessEnhancer = null
        exoView.player = null
        exoPlayer?.release()
        exoPlayer = null
        try {
            simpleCache?.release()
        } catch (_: Throwable) {
        }
        simpleCache = null
    }

    private fun releaseVlcOnly() {
        try {
            vlcPlayer?.stop()
            vlcPlayer?.detachViews()
            vlcPlayer?.release()
        } catch (_: Throwable) {
        }
        vlcPlayer = null
        try {
            libVlc?.release()
        } catch (_: Throwable) {
        }
        libVlc = null
    }

    private fun releasePlayers() {
        releaseExoOnly()
        releaseVlcOnly()
    }

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        releasePlayers()
        ArgusNativePlayerState.activityRef = null
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    private fun applyImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        } else {
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                )
        }
    }

    private fun resolveCustomSubFont() {
        customSubFontPath = null
        customSubTypeface = null
        if (subFontDataUrl.isNotBlank()) {
            try {
                val clean = subFontDataUrl.substringAfter(",", subFontDataUrl)
                val bytes = Base64.decode(clean, Base64.DEFAULT)
                if (bytes.isNotEmpty()) {
                    val ext = if (subFontDataUrl.contains("otf", ignoreCase = true)) "otf" else "ttf"
                    val outFile = File(cacheDir, "custom_sub_font.$ext")
                    outFile.writeBytes(bytes)
                    customSubFontPath = outFile.absolutePath
                    customSubTypeface = Typeface.createFromFile(outFile)
                    return
                }
            } catch (_: Throwable) {
            }
        }
        if (subFontFamily.isNotBlank()) {
            try {
                customSubTypeface = Typeface.create(subFontFamily, Typeface.NORMAL)
            } catch (_: Throwable) {
            }
        }
    }

    private fun guessSubtitleMime(url: String): String {
        val lower = url.lowercase(Locale.US)
        return when {
            lower.contains(".vtt") -> MimeTypes.TEXT_VTT
            lower.contains(".ass") || lower.contains(".ssa") -> MimeTypes.TEXT_SSA
            else -> MimeTypes.APPLICATION_SUBRIP
        }
    }

    private fun formatMs(ms: Long): String {
        val totalSec = (ms / 1000L).coerceAtLeast(0L)
        val hours = totalSec / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        return if (hours > 0L) {
            String.format(Locale.US, "%d:%02d:%02d", hours, mins, secs)
        } else {
            String.format(Locale.US, "%02d:%02d", mins, secs)
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }
}
