package app.harbor

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

/** What the app is busy with, and with it the kind of service Android has to know about. */
data class BackgroundWork(val serving: Boolean, val recording: Boolean, val downloading: Boolean) {
    val none get() = !serving && !recording && !downloading
    /** A download also goes on without its notification. The others need one that people can see. */
    fun allowed(visible: Boolean) = if (visible) this else BackgroundWork(false, false, downloading)
    val types: Int get() =
        (if (serving) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0) or
            (if (recording || downloading) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
}

class HarborBackgroundService : Service() {
    private var multicast: WifiManager.MulticastLock? = null
    private var awake: PowerManager.WakeLock? = null
    private var wifiAwake: WifiManager.WifiLock? = null
    private var work = BackgroundWork(false, false, false)
    private var servingText = ""
    private val sleeper = Handler(Looper.getMainLooper())

    companion object {
        private const val ID = 11471
        /** 11470 is the music player. */
        private const val PAUSED_ID = 11469
        private const val CONTROL = "app.harbor.download."
        private const val STOP_DELAY_MS = 1000L
        /** The page syncs every five minutes while bytes come in. A download that hangs lets the phone sleep. */
        private const val AWAKE_MS = 15 * 60_000L
        /** Hands a pressed button of the download notification to the page. */
        private var onControl: ((String) -> Unit)? = null
        private val main = Handler(Looper.getMainLooper())
        /** The service while it is in the foreground. */
        private var running: HarborBackgroundService? = null
        /** Asked to start, but Android has not started it yet. Stopping it now would crash the app. */
        private var starting = false
        // Seeded from the clock: a restarted process must not reuse an earlier alert's id and replace it.
        private val sequence = AtomicInteger(ID + 1 + (System.currentTimeMillis() / 1000 and 0x3FFFFFFF).toInt())
        private fun notification(context: Context, ongoing: Boolean, text: String, title: String, link: String?,
            download: JSONObject? = null, quiet: Boolean = false): Notification {
            val channel = if (ongoing) "harbor.background" else if (quiet) "harbor.episodes" else "harbor.alerts"
            val manager = context.getSystemService(NotificationManager::class.java)
            val importance = if (ongoing || quiet) NotificationManager.IMPORTANCE_LOW else NotificationManager.IMPORTANCE_DEFAULT
            manager.createNotificationChannel(NotificationChannel(channel, if (ongoing) "Harbor" else if (quiet) "Harbor · Episodes" else "Harbor · Alerts", importance))
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                if (link?.startsWith("harbor://detail/") == true) {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse(link)
                }
            }
            // Progress comes often: it reuses one intent, only an alert needs its own.
            val pending = PendingIntent.getActivity(context, if (ongoing) ID else sequence.incrementAndGet(), intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            return Notification.Builder(context, channel)
                .setContentTitle(title).setContentText(text)
                .setSmallIcon(R.drawable.harbor_status)
                .setContentIntent(pending).setOngoing(ongoing).setAutoCancel(!ongoing)
                .apply { download?.let { addDownload(context, it) } }.build()
        }

        private fun Notification.Builder.addDownload(context: Context, download: JSONObject) {
            setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS)
            setProgress(100, download.optInt("progress"), download.isNull("progress"))
            val actions = download.getJSONArray("actions")
            for (i in 0 until actions.length()) {
                val action = actions.getJSONObject(i)
                addAction(Notification.Action.Builder(null, action.getString("label"),
                    press(context, action.getString("id"))).build())
            }
        }

        private fun press(context: Context, id: String) = PendingIntent.getService(context, 0,
            Intent(context, HarborBackgroundService::class.java).setAction(CONTROL + id),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** Paused downloads need no service. This one can be swiped away. */
        private fun showPaused(context: Context, paused: JSONObject?) {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (paused == null) { manager.cancel(PAUSED_ID); return }
            val shown = notification(context, true, paused.getString("text"), paused.getString("title"), null, paused)
            shown.flags = shown.flags and Notification.FLAG_ONGOING_EVENT.inv()
            // Without this the next change of any download would bring it back.
            shown.deleteIntent = press(context, "dismiss")
            manager.notify(PAUSED_ID, shown)
        }

        fun alert(host: Context, args: JSONObject, quiet: Boolean = false) {
            val manager = host.getSystemService(NotificationManager::class.java)
            check(manager.areNotificationsEnabled())
            manager.notify(sequence.incrementAndGet(), notification(host, false, args.getString("body"),
                args.getString("title"), args.optString("deepLink"), quiet = quiet))
        }

        fun sync(host: Activity, args: JSONObject, control: (String) -> Unit) {
            val context = host.applicationContext
            onControl = control
            showPaused(context, args.optJSONObject("paused"))
            val download = args.optJSONObject("download")
            val asked = BackgroundWork(args.optBoolean("serving"), args.optBoolean("recording"), args.optBoolean("downloading"))
            val visible = context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
            val work = asked.allowed(visible)
            main.removeCallbacksAndMessages(null)
            if (work.none) {
                stopSoon(context)
                check(asked.none)
                return
            }
            val text = args.getString("text")
            val servingText = args.optString("servingText")
            // Android may refuse a start from the background, but not a change of what already runs.
            running?.let { it.show(work, text, servingText, download); return }
            context.startForegroundService(Intent(context, HarborBackgroundService::class.java)
                .putExtra("serving", work.serving).putExtra("recording", work.recording)
                .putExtra("downloading", work.downloading).putExtra("text", text).putExtra("servingText", servingText)
                .putExtra("download", download?.toString()))
            starting = true
        }

        /** Waits a moment, which also carries the service over the gap between two downloads. */
        private fun stopSoon(context: Context) {
            main.postDelayed({
                if (starting) stopSoon(context)
                else context.stopService(Intent(context, HarborBackgroundService::class.java))
            }, STOP_DELAY_MS)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        intent?.action?.takeIf { it.startsWith(CONTROL) }?.let { pressed ->
            val control = onControl
            // Without the page there is nothing left to resume from here: Harbor lists it when it opens.
            if (control == null) showPaused(this, null) else control(pressed.removePrefix(CONTROL))
            if (running !== this && !starting) stopSelf(startId)
            return START_NOT_STICKY
        }
        starting = false
        val asked = BackgroundWork(intent?.getBooleanExtra("serving", false) == true,
            intent?.getBooleanExtra("recording", false) == true, intent?.getBooleanExtra("downloading", false) == true)
        if (asked.none) { stopSelf(startId); return START_NOT_STICKY }
        running = this
        show(asked, intent?.getStringExtra("text").orEmpty(), intent?.getStringExtra("servingText").orEmpty(),
            intent?.getStringExtra("download")?.let(::JSONObject))
        return START_NOT_STICKY
    }

    private fun show(next: BackgroundWork, text: String, servingText: String, download: JSONObject?) {
        this.servingText = servingText
        val active = if (download == null) notification(this, true, text, "Harbor", null)
            // Remote access and a recording stay named next to the download.
            else notification(this, true, if (next.serving || next.recording) "$text · ${download.getString("title")}"
                else download.getString("text"), if (next.serving || next.recording) "Harbor" else download.getString("title"),
                null, download)
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, active, next.types) else startForeground(ID, active)
        } catch (refused: IllegalStateException) {
            // Android allows downloads six hours a day in the background, remote access has no limit.
            if (next.serving && next.types != ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) keepServing() else end()
            return
        }
        work = next
        holdMulticast(next.serving)
        holdAwake(next.downloading)
    }

    private fun keepServing() = show(BackgroundWork(true, false, false), servingText, servingText, null)

    /** Leaves [running] at once, so work that comes back meanwhile starts a new service. */
    private fun end() {
        if (running === this) running = null
        stopSelf()
    }

    override fun onTimeout(startId: Int, fgsType: Int) { if (work.serving) keepServing() else end() }

    private fun holdMulticast(on: Boolean) {
        if (on && multicast == null) {
            val wifi = applicationContext.getSystemService(WifiManager::class.java)
            multicast = wifi?.createMulticastLock("Harbor:LAN")?.apply { acquire() }
        } else if (!on) {
            multicast?.let { if (it.isHeld) it.release() }
            multicast = null
        }
    }

    private fun holdAwake(on: Boolean) {
        sleeper.removeCallbacksAndMessages(null)
        if (on && awake == null) {
            awake = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Harbor:download").apply { setReferenceCounted(false) }
            @Suppress("DEPRECATION")
            wifiAwake = applicationContext.getSystemService(WifiManager::class.java)
                ?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Harbor:download")
                ?.apply { setReferenceCounted(false); acquire() }
        }
        if (on) {
            // A little longer than the timer, which also gives back the lock on the wifi.
            awake?.acquire(AWAKE_MS + 10_000L)
            sleeper.postDelayed({ holdAwake(false) }, AWAKE_MS)
        } else {
            awake?.let { if (it.isHeld) it.release() }
            wifiAwake?.let { if (it.isHeld) it.release() }
            awake = null
            wifiAwake = null
        }
    }

    override fun onDestroy() {
        if (running === this) running = null
        holdMulticast(false)
        holdAwake(false)
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
