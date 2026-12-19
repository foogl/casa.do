package app.casadu.android

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import app.casadu.android.push.Push
import app.casadu.android.push.PushPlugin
import app.casadu.android.widget.RefreshWorker
import com.getcapacitor.BridgeActivity
import com.getcapacitor.CapConfig
import kotlinx.coroutines.launch

/**
 * Capacitor-Hülle: lädt das casadu des Haushalts (Adresse aus der Einrichtung).
 * Sobald man dort angemeldet ist, holt sich die App mit der Sitzung einen eigenen Geräteschlüssel fürs Widget.
 */
class MainActivity : BridgeActivity() {
    private lateinit var prefs: Prefs
    private val handler = Handler(Looper.getMainLooper())
    private var pairing = false
    private val askPush = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) enablePush() }

    private val pairLoop = object : Runnable {
        override fun run() {
            maybePair()
            if (prefs.token == null) handler.postDelayed(this, 4000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        prefs = Prefs(this)
        val base = prefs.baseUrl
        if (base == null) {
            super.onCreate(savedInstanceState)
            startActivity(Intent(this, SettingsActivity::class.java))
            finish()
            return
        }
        val host = Uri.parse(base).host ?: ""
        config = CapConfig.Builder(this)
            .setServerUrl(base)
            .setAllowNavigation(arrayOf(host))
            .setAppendedUserAgentString("casadu-android/${BuildConfig.VERSION_NAME}")
            .setBackgroundColor(if (isNight()) "#0B1020" else "#F6F7FB")
            .create()
        registerPlugin(AppUpdatePlugin::class.java)
        registerPlugin(PushPlugin::class.java)
        registerPlugin(SpeechPlugin::class.java)
        super.onCreate(savedInstanceState)
        AppUpdater.cleanUp(applicationContext)
        openPath(intent)
        Push.refresh(this)
    }

    private fun isNight() =
        (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openPath(intent)
    }

    /** Vom Widget oder einer Verknüpfung: bestimmte Seite öffnen */
    private fun openPath(intent: Intent?) {
        val path = intent?.getStringExtra("path") ?: return
        val base = prefs.baseUrl ?: return
        intent.removeExtra("path")
        bridge?.webView?.post { bridge?.webView?.loadUrl(base + path) }
    }

    override fun onResume() {
        super.onResume()
        if (::prefs.isInitialized && prefs.baseUrl != null && prefs.token == null) {
            handler.removeCallbacks(pairLoop)
            handler.postDelayed(pairLoop, 1500)
        }
        offerPush()
    }

    /** Einmal nach der Anmeldung: Android fragt, ob casadu benachrichtigen darf. Später über casadu → Einstellungen → Benachrichtigungen. */
    private fun offerPush() {
        if (!::prefs.isInitialized || prefs.token == null || prefs.pushAsked || !Push.supported(this)) return
        prefs.pushAsked = true
        if (Push.needsPermission(this)) askPush.launch(Manifest.permission.POST_NOTIFICATIONS) else enablePush()
    }

    private fun enablePush() {
        lifecycleScope.launch { try { Push.enable(this@MainActivity) } catch (_: Exception) { /* in den Einstellungen erneut möglich */ } }
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(pairLoop)
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush()
        // Änderungen aus der App gleich im Widget zeigen
        if (::prefs.isInitialized && prefs.token != null) RefreshWorker.refreshSoon(this)
    }

    private fun maybePair() {
        val base = prefs.baseUrl ?: return
        if (prefs.token != null || pairing) return
        val cookies = CookieManager.getInstance().getCookie(base) ?: return
        if (!cookies.contains("home_sid=")) return // noch nicht angemeldet
        pairing = true
        lifecycleScope.launch {
            try {
                val name = (Build.MODEL ?: "Android").take(30)
                val r = Api.pairWithCookies(base, cookies, name)
                if (prefs.token == null) {
                    prefs.token = r.first
                    prefs.userName = r.second
                    RefreshWorker.schedule(this@MainActivity)
                    offerPush()
                    RefreshWorker.refreshSoon(this@MainActivity)
                    Toast.makeText(this@MainActivity, "Widget verbunden" + (if (r.second.isNotBlank()) " (${r.second})" else ""), Toast.LENGTH_SHORT).show()
                }
            } catch (_: Exception) {
                // nicht angemeldet oder offline: beim nächsten Durchlauf erneut
            } finally {
                pairing = false
            }
        }
    }
}
