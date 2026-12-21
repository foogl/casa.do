package app.casadu.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.CookieManager
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Aktualisiert die App: aus dem Play Store installierte über den Play Store, sonst mit der APK,
 * die das eigene casadu bereitstellt. Die Adresse steht fest (baseUrl), die Webseite kann keine andere vorgeben.
 * Dass die neue APK mit demselben Schlüssel signiert ist, prüft Android selbst bei der Installation.
 */
object AppUpdater {
    enum class Phase { IDLE, DOWNLOADING, PERMISSION, READY, ERROR }

    @Volatile var phase = Phase.IDLE; private set
    @Volatile var percent = 0; private set
    @Volatile var error: String? = null; private set

    /** Installation starten, sobald die App (wieder) im Vordergrund ist */
    private var installPending = false
    private var resumed = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    fun fromPlayStore(context: Context): Boolean = try {
        val pm = context.packageManager
        val installer = if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(context.packageName).installingPackageName
        else @Suppress("DEPRECATION") pm.getInstallerPackageName(context.packageName)
        installer == "com.android.vending"
    } catch (_: Exception) { false }

    fun openStore(activity: Activity) {
        val id = activity.packageName
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$id")).setPackage("com.android.vending"))
        } catch (_: Exception) {
            activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$id")))
        }
    }

    fun start(activity: Activity) {
        if (phase == Phase.DOWNLOADING) return
        val app = activity.applicationContext
        if (phase == Phase.READY && apk(app).exists()) return continueInstall(activity) // schon geladen
        phase = Phase.DOWNLOADING; percent = 0; error = null
        scope.launch {
            try {
                withContext(Dispatchers.IO) { download(app) }
                phase = Phase.READY
                installPending = true
                // activity kann inzwischen neu erstellt sein: dann übernimmt onResume
                if (resumed && !activity.isFinishing && !activity.isDestroyed) continueInstall(activity)
            } catch (e: Exception) {
                error = (e as? ApiException)?.message ?: "Der Download hat nicht geklappt. Bitte die Verbindung prüfen und erneut versuchen."
                phase = Phase.ERROR
            }
        }
    }

    fun onResume(activity: Activity) {
        resumed = true
        if (phase == Phase.PERMISSION) {
            // zurück aus den Einstellungen: ohne Erlaubnis nicht gleich wieder dorthin schicken
            phase = Phase.READY
            installPending = activity.packageManager.canRequestPackageInstalls()
        }
        if (installPending) continueInstall(activity)
    }

    fun onPause() { resumed = false }

    private fun apk(context: Context) = File(File(context.cacheDir, "update").apply { mkdirs() }, "casadu.apk")

    private fun continueInstall(activity: Activity) {
        installPending = false
        try {
            if (!activity.packageManager.canRequestPackageInstalls()) {
                phase = Phase.PERMISSION
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
                return
            }
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", apk(activity))
            activity.startActivity(
                Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
            )
        } catch (_: Exception) {
            error = "Die Installation lässt sich auf diesem Gerät nicht starten."
            phase = Phase.ERROR
        }
    }

    private fun download(context: Context) {
        val base = Prefs(context).baseUrl ?: throw ApiException("Nicht eingerichtet")
        val target = apk(context)
        val part = File(target.path + ".part")
        val conn = (URL("$base/api/app/android.apk").openConnection() as HttpURLConnection).apply {
            connectTimeout = 8000
            readTimeout = 30000
            instanceFollowRedirects = false // Sitzung nie an eine andere Adresse weitergeben
            setRequestProperty("Accept-Encoding", "identity") // sonst fehlt die Größe für den Fortschritt
            setRequestProperty("User-Agent", "casadu-android/${BuildConfig.VERSION_NAME}")
            CookieManager.getInstance().getCookie(base)?.let { setRequestProperty("Cookie", it) }
        }
        try {
            when (val code = conn.responseCode) {
                200 -> Unit
                401 -> throw ApiException("Bitte zuerst in casa.do anmelden.", code)
                404 -> throw ApiException("Die neue Version ist nicht mehr bereitgestellt.", code)
                else -> throw ApiException("Der Download hat nicht geklappt (Fehler $code).", code)
            }
            val total = conn.contentLengthLong
            var done = 0L
            conn.inputStream.use { input ->
                part.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        done += n
                        if (total > 0) percent = (done * 100 / total).toInt()
                    }
                }
            }
            if (total > 0 && done != total) throw ApiException("Der Download wurde unterbrochen. Bitte erneut versuchen.")
            val pm = context.packageManager
            val info = pm.getPackageArchiveInfo(part.path, 0)
            if (info == null || info.packageName != context.packageName) throw ApiException("Die geladene Datei ist keine gültige casa.do-App.")
            if (PackageInfoCompat.getLongVersionCode(info) <= BuildConfig.VERSION_CODE) throw ApiException("Diese Version ist schon installiert.")
            target.delete()
            if (!part.renameTo(target)) throw ApiException("Zu wenig Speicherplatz für das Update.")
        } finally {
            part.delete()
            conn.disconnect()
        }
    }

    /** Nach einem Update die geladene Datei wieder wegräumen */
    fun cleanUp(context: Context) {
        if (phase == Phase.IDLE) scope.launch(Dispatchers.IO) {
            val f = apk(context)
            val v = if (f.exists()) context.packageManager.getPackageArchiveInfo(f.path, 0)?.let { PackageInfoCompat.getLongVersionCode(it) } ?: 0 else return@launch
            if (v <= BuildConfig.VERSION_CODE) f.delete()
        }
    }
}
