package app.casadu.android.widget

import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.updateAll
import app.casadu.android.Api
import app.casadu.android.Prefs
import app.casadu.android.Timeline
import org.json.JSONObject

val KeyType = ActionParameters.Key<String>("type")
val KeyId = ActionParameters.Key<String>("id")

/** Abhaken direkt im Widget: sofort ausblenden, dann an casadu melden und neu laden */
class CompleteAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val type = parameters[KeyType] ?: return
        val id = parameters[KeyId] ?: return
        val prefs = Prefs(context)
        prefs.timelineJson?.let { json ->
            try {
                prefs.timelineJson = Timeline.toJson(Timeline.parse(JSONObject(json)).without(type, id))
                TimelineWidget().updateAll(context)
            } catch (_: Exception) { }
        }
        try {
            Api.complete(context, type, id)
        } catch (e: Exception) {
            prefs.lastError = "Abhaken fehlgeschlagen: ${e.message}"
        }
        RefreshWorker.refreshNow(context)
    }
}

class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.refreshNow(context)
    }
}
