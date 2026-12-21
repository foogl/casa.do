package app.casadu.android.push

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.casadu.android.Api
import app.casadu.android.ApiException
import app.casadu.android.MainActivity
import app.casadu.android.Prefs
import app.casadu.android.R
import app.casadu.android.widget.RefreshWorker
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/**
 * Push in der App. Die eingebettete Ansicht kennt kein Web Push, deshalb meldet sich die App selbst bei den
 * Google-Diensten des Geräts an, mit dem VAPID-Schlüssel des eigenen casadu. Ein Firebase-Projekt braucht es nicht;
 * für den Server ist die App ein Gerät wie jeder Browser, Inhalte bleiben Ende-zu-Ende-verschlüsselt (RFC 8291).
 */
object Push {
    private const val CHANNEL = "casadu"
    private const val GMS = "com.google.android.gms"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var waiting: CompletableDeferred<String?>? = null // null = angemeldet, sonst Fehlertext

    fun supported(context: Context): Boolean =
        try { context.packageManager.getPackageInfo(GMS, 0); true } catch (_: PackageManager.NameNotFoundException) { false }

    fun needsPermission(context: Context) = Build.VERSION.SDK_INT >= 33 &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    fun allowed(context: Context) = !needsPermission(context) && NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun active(context: Context) = Prefs(context).run { pushOn && pushId != null } && allowed(context)

    /** Gerät anmelden und warten, bis casadu es kennt. Wirft ApiException mit verständlichem Text. */
    suspend fun enable(context: Context) {
        val app = context.applicationContext
        if (!supported(app)) throw ApiException("Auf diesem Gerät fehlen die Google-Dienste. Ohne sie sind keine Push-Benachrichtigungen möglich.")
        if (!allowed(app)) throw ApiException("Benachrichtigungen sind für casa.do ausgeschaltet. Bitte in den Android-Einstellungen unter Apps → casa.do → Benachrichtigungen erlauben.")
        val prefs = Prefs(app)
        val vapid = Api.pushKey(app)
        val done = CompletableDeferred<String?>()
        waiting = done
        prefs.pushOn = true
        prefs.pushId = null // immer neu beim Server melden, auch wenn sich die Adresse nicht geändert hat
        prefs.pushKey = vapid
        register(app, vapid)
        val error = withTimeoutOrNull(30_000) { done.await() ?: "" } ?: "Die Anmeldung dauert zu lange. Bitte später noch einmal versuchen."
        waiting = null
        if (error.isNotEmpty()) throw ApiException(error)
    }

    /** Beim Start: Anmeldung auffrischen, Google vergibt ab und zu neue Adressen */
    fun refresh(context: Context) {
        val prefs = Prefs(context)
        val vapid = prefs.pushKey ?: return
        if (prefs.pushOn && prefs.token != null && supported(context)) register(context.applicationContext, vapid)
    }

    private fun register(app: Context, vapid: String) {
        UnifiedPush.saveDistributor(app, app.packageName) // immer der eingebaute Weg über die Google-Dienste
        UnifiedPush.register(app, vapid = vapid)
    }

    suspend fun disable(context: Context) {
        val app = context.applicationContext
        val prefs = Prefs(app)
        if (!prefs.pushOn) return
        prefs.pushOn = false
        prefs.pushSubscription?.let { Api.pushUnsubscribe(app, JSONObject(it).getString("endpoint")) }
        prefs.pushId = null
        prefs.pushSubscription = null
        UnifiedPush.unregister(app)
    }

    internal fun onEndpoint(context: Context, endpoint: PushEndpoint) {
        val app = context.applicationContext
        val prefs = Prefs(app)
        val keys = endpoint.pubKeySet
        if (!prefs.pushOn || keys == null) return
        val sub = JSONObject().put("endpoint", endpoint.url)
            .put("keys", JSONObject().put("p256dh", keys.pubKey).put("auth", keys.auth)).toString()
        if (sub == prefs.pushSubscription && prefs.pushId != null) return
        prefs.pushSubscription = sub
        prefs.pushId = null
        scope.launch {
            try {
                send(app)
                waiting?.complete(null)
            } catch (e: Exception) {
                waiting?.complete(if (e is ApiException) e.message else "Keine Verbindung zu casa.do")
                SendWorker.enqueue(app)
            }
        }
    }

    internal fun onFailed(reason: FailedReason) {
        waiting?.complete(if (reason == FailedReason.NETWORK) "Keine Internetverbindung" else "Die Anmeldung bei den Google-Diensten hat nicht geklappt. Bitte später noch einmal versuchen.")
    }

    internal suspend fun send(app: Context) {
        val prefs = Prefs(app)
        val sub = prefs.pushSubscription ?: return
        if (!prefs.pushOn || prefs.pushId != null) return
        prefs.pushId = Api.pushSubscribe(app, JSONObject(sub), "${(Build.MODEL ?: "Android").take(60)} · casa.do-App")
    }

    internal fun show(context: Context, message: PushMessage) {
        if (!message.decrypted || !allowed(context)) return
        val d = try { JSONObject(String(message.content)) } catch (_: Exception) { return }
        val path = d.optString("url").takeIf { it.startsWith("/") && !it.startsWith("//") } ?: "/"
        val tag = d.optString("tag").ifBlank { "casadu" }
        val open = Intent(context, MainActivity::class.java)
            .setData(Uri.parse("casadu://push/${Uri.encode(tag)}")) // eigene Absicht je Hinweis
            .putExtra("path", path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Benachrichtigungen", NotificationManager.IMPORTANCE_HIGH))
        val body = d.optString("body")
        manager.notify(tag, 1, NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF1F8EF1.toInt())
            .setContentTitle(d.optString("title").ifBlank { "casa.do" })
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build())
        if (Prefs(context).token != null) RefreshWorker.refreshNow(context) // Widget zeigt das Neue gleich mit
    }
}

/** Nimmt Adresse und Nachrichten von der Push-Bibliothek entgegen */
class CasaduPushService : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) = Push.onEndpoint(this, endpoint)
    override fun onMessage(message: PushMessage, instance: String) = Push.show(this, message)
    override fun onRegistrationFailed(reason: FailedReason, instance: String) = Push.onFailed(reason)
    override fun onUnregistered(instance: String) { Prefs(this).pushId = null }
}

/** Meldet die Push-Adresse an casadu, sobald wieder Verbindung besteht */
class SendWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = try {
        Push.send(applicationContext)
        Result.success()
    } catch (e: Exception) {
        if (e is ApiException && e.status in 400..499 || runAttemptCount > 8) Result.failure() else Result.retry()
    }

    companion object {
        fun enqueue(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork(
                "casadu-push", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SendWorker>()
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build(),
            )
        }
    }
}
