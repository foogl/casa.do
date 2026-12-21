package app.casadu.android

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import app.casadu.android.push.Push
import app.casadu.android.widget.RefreshWorker
import kotlinx.coroutines.launch

/** Einrichtung (Adresse), Widget-Einstellungen und Abmelden. Dient auch als Konfiguration des Widgets. */
class SettingsActivity : ComponentActivity() {
    private lateinit var prefs: Prefs
    private lateinit var content: LinearLayout
    private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            // Widget wird auch angelegt, wenn man hier nur zurück tippt
            setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        }

        WindowCompat.setDecorFitsSystemWindows(window, false)
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !night

        val scroll = ScrollView(this)
        content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(24), dp(20), dp(24)) }
        scroll.addView(content)
        setContentView(scroll)
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        render()
    }

    override fun onResume() {
        super.onResume()
        if (::content.isInitialized) render()
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
    private fun color(id: Int) = ContextCompat.getColor(this, id)

    private fun text(s: String, size: Float = 15f, bold: Boolean = false, muted: Boolean = false, top: Int = 0) = TextView(this).apply {
        text = s
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        setTextColor(color(if (muted) R.color.muted else R.color.ink))
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        setPadding(0, dp(top), 0, dp(4))
    }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(14))
        background = GradientDrawable().apply { cornerRadius = dp(18).toFloat(); setColor(color(R.color.card)) }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) }
    }

    private fun button(label: String, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(if (primary) 0xFFFFFFFF.toInt() else color(R.color.accent))
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            if (primary) setColor(color(R.color.accent)) else { setColor(0); setStroke(dp(1), color(R.color.accent)) }
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        setOnClickListener { onClick() }
    }

    private fun radios(options: List<Pair<String, String>>, selected: String, onChange: (String) -> Unit) = RadioGroup(this).apply {
        options.forEachIndexed { i, (key, label) ->
            addView(RadioButton(this@SettingsActivity).apply {
                id = View.generateViewId(); text = label; tag = key
                setTextColor(color(R.color.ink)); isChecked = key == selected
            })
        }
        setOnCheckedChangeListener { g, id -> (g.findViewById<View>(id)?.tag as? String)?.let(onChange) }
    }

    private fun render() {
        content.removeAllViews()
        content.addView(text("casa.do", 28f, bold = true))
        val base = prefs.baseUrl
        if (base == null) renderSetup() else renderSettings(base)
    }

    private fun renderSetup() {
        content.addView(text("Gib die Adresse deines casa.do ein, so wie du sie im Browser öffnest.", muted = true, top = 4))
        val c = card()
        val input = EditText(this).apply {
            hint = "z. B. https://casa.example.de"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
            setSingleLine()
            setTextColor(color(R.color.ink))
        }
        val status = text("", 13f, muted = true)
        val go = button("Verbinden", primary = true) {}
        val connect = {
            status.text = "Prüfe Verbindung …"
            go.isEnabled = false
            lifecycleScope.launch {
                try {
                    prefs.baseUrl = Api.check(input.text.toString())
                    startActivity(Intent(this@SettingsActivity, MainActivity::class.java))
                    if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) finish() else render()
                } catch (e: Exception) {
                    status.text = e.message ?: "Verbindung fehlgeschlagen"
                    status.setTextColor(color(R.color.danger))
                } finally {
                    go.isEnabled = true
                }
            }
        }
        go.setOnClickListener { connect() }
        input.setOnEditorActionListener { _, _, _ -> connect(); true }
        c.addView(text("Adresse", 13f, bold = true))
        c.addView(input)
        c.addView(go)
        c.addView(status)
        content.addView(c)
        content.addView(text("Danach meldest du dich wie gewohnt an. Das Widget verbindet sich dabei automatisch mit einem eigenen Geräteschlüssel, den du in casadu unter Einstellungen → KI & Verbindungen jederzeit löschen kannst.", 13f, muted = true, top = 14))
    }

    private fun renderSettings(base: String) {
        content.addView(text(base.removePrefix("https://").removePrefix("http://"), muted = true, top = 2))

        val acc = card()
        if (prefs.token != null) {
            acc.addView(text("Widget verbunden", bold = true))
            acc.addView(text(prefs.userName?.let { "Angemeldet als $it" } ?: "Angemeldet", 13f, muted = true))
            prefs.lastError?.let { acc.addView(text(it, 13f).apply { setTextColor(color(R.color.danger)) }) }
        } else {
            acc.addView(text("Widget noch nicht verbunden", bold = true))
            acc.addView(text("Öffne casa.do und melde dich an. Das Widget verbindet sich dann von selbst.", 13f, muted = true))
        }
        acc.addView(button("casa.do öffnen", primary = true) { startActivity(Intent(this, MainActivity::class.java)) })
        content.addView(acc)

        val w = card()
        w.addView(text("Timeline-Widget", bold = true))
        w.addView(text("Haushaltsaufgaben", 13f, bold = true, top = 8))
        w.addView(radios(listOf("mine" to "Meine und offene für alle", "all" to "Alle im Haushalt"), prefs.choreScope) { prefs.choreScope = it; RefreshWorker.refreshSoon(this) })
        w.addView(text("Zeitraum", 13f, bold = true, top = 8))
        w.addView(radios(listOf("7" to "7 Tage", "14" to "14 Tage", "31" to "1 Monat"), prefs.days.toString()) { prefs.days = it.toInt(); RefreshWorker.refreshSoon(this) })
        w.addView(text("Termine, Google Tasks/To-dos und Aufgaben stehen untereinander. Nicht erledigte Aufgaben wandern automatisch zu „Heute“ und sind als überfällig markiert. Das Widget aktualisiert sich alle 15 Minuten und sobald du die App verlässt.", 12f, muted = true, top = 8))
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) w.addView(button("Fertig", primary = true) { RefreshWorker.refreshSoon(this); finish() })
        else w.addView(button("Widget jetzt aktualisieren") { RefreshWorker.refreshSoon(this) })
        content.addView(w)

        val s = card()
        s.addView(text("Konto", bold = true))
        if (prefs.token != null) s.addView(button("Abmelden") {
            lifecycleScope.launch {
                Push.disable(this@SettingsActivity)
                Api.unpair(this@SettingsActivity)
                prefs.signOut()
                CookieManager.getInstance().removeAllCookies(null)
                RefreshWorker.refreshSoon(this@SettingsActivity)
                render()
            }
        })
        s.addView(button("Andere casa.do-Adresse") {
            lifecycleScope.launch {
                Push.disable(this@SettingsActivity)
                Api.unpair(this@SettingsActivity)
                prefs.forgetServer()
                CookieManager.getInstance().removeAllCookies(null)
                RefreshWorker.cancel(this@SettingsActivity)
                RefreshWorker.refreshSoon(this@SettingsActivity)
                render()
            }
        })
        s.addView(text("Version ${BuildConfig.VERSION_NAME}", 12f, muted = true, top = 10).apply { gravity = Gravity.START })
        content.addView(s)
    }
}
