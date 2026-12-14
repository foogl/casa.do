package app.casadu.android.widget

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.casadu.android.Api
import app.casadu.android.Prefs
import java.util.concurrent.TimeUnit

/** Lädt die Timeline vom Server und zeichnet alle Widgets neu */
class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        refreshDirect(applicationContext)
        scheduleMidnight(applicationContext)
        return Result.success()
    }

    companion object {
        private const val PERIODIC = "casadu-timeline"
        private const val NOW = "casadu-timeline-now"
        private const val MIDNIGHT = "casadu-timeline-midnight"
        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        /** Daten holen und Widgets neu zeichnen (ohne Warteschlange) */
        suspend fun refreshDirect(context: Context, syncFirst: Boolean = false) {
            val prefs = Prefs(context)
            if (prefs.baseUrl != null && prefs.token != null) {
                if (syncFirst) Api.syncNow(context) // erst Google abgleichen, dann laden
                try { Api.refreshTimeline(context) } catch (_: Exception) { /* Fehler steht in prefs.lastError */ }
            }
            TimelineWidget.refreshAll(context)
        }

        /** Sofort im Hintergrund aktualisieren, z. B. beim Verlassen der App */
        fun refreshSoon(context: Context) {
            val app = context.applicationContext
            scope.launch { refreshDirect(app, syncFirst = true) }
            refreshNow(app) // Sicherheitsnetz, falls der Prozess vorher beendet wird
        }

        /** Kurz nach Mitternacht neu laden, damit „Heute“ und Überfälliges stimmen */
        fun scheduleMidnight(context: Context) {
            val now = java.time.ZonedDateTime.now()
            val next = now.toLocalDate().plusDays(1).atTime(0, 1).atZone(now.zone)
            val delay = java.time.Duration.between(now, next).toMillis()
            WorkManager.getInstance(context).enqueueUniqueWork(
                MIDNIGHT, ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<RefreshWorker>().setInitialDelay(delay, TimeUnit.MILLISECONDS).build(),
            )
        }

        fun schedule(context: Context) {
            val req = PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun refreshNow(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<RefreshWorker>().build())
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        }
    }
}
