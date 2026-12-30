package app.harbor

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

// Keep one wakeup for all opt-in local alerts. No webhook URLs or credentials leave the WebView.
class HarborAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = refresh(context, null)

    companion object {
        private fun deliver(context: Context, group: String, event: JSONObject) {
            // An open Harbor downloads the episode by itself.
            if (group == "downloads" && onScreen()) return
            // An episode can wait: no sound, and a switch of its own in the settings of Android.
            runCatching { HarborBackgroundService.alert(context, event, quiet = group == "downloads") }
        }

        private fun onScreen(): Boolean {
            val state = ActivityManager.RunningAppProcessInfo()
            ActivityManager.getMyMemoryState(state)
            return state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        }

        fun refresh(context: Context, request: JSONObject?) {
            val prefs = context.getSharedPreferences("harbor.alarms", Context.MODE_PRIVATE)
            val manager = context.getSystemService(AlarmManager::class.java)
            val wake = PendingIntent.getBroadcast(context, 0, Intent(context, HarborAlarm::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val now = System.currentTimeMillis()
            var next = Long.MAX_VALUE
            val edit = prefs.edit()
            for (group in listOf("sports","tv","downloads")) {
                // A match is over soon, an episode is as new the next morning.
                val late = if (group == "downloads") 86400000L else 1800000L
                val replace = request?.optString("group") == group
                if (replace && request!!.optBoolean("enabled")) {
                    // Deliver due reminders before a periodic schedule refresh can discard them.
                    val old = JSONArray(prefs.getString(group,"[]"))
                    for (i in 0 until old.length()) {
                        val event = old.getJSONObject(i)
                        if (now - event.getLong("at") in 0L until late)
                            deliver(context,group,event)
                    }
                }
                val events = if (replace) request!!.getJSONArray("events") else JSONArray(prefs.getString(group,"[]"))
                val pending = JSONArray()
                for (i in 0 until minOf(events.length(), 200)) {
                    val event = events.getJSONObject(i)
                    val at = event.getLong("at")
                    if (at <= now) {
                        if (!replace && now - at < late) deliver(context,group,event)
                    } else {
                        next = minOf(next, at)
                        pending.put(event)
                    }
                }
                edit.putString(group,pending.toString())
            }
            edit.apply()
            if (next == Long.MAX_VALUE) manager.cancel(wake)
            else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake)
        }
    }
}
