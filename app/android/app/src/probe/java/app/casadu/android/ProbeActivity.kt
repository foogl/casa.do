package app.casadu.android

import android.app.Activity
import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.widget.FrameLayout
import app.casadu.android.push.Push
import app.casadu.android.widget.TimelineWidgetReceiver
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Nur im Probe-Build: zeigt das echte Widget wie ein Startbildschirm (Test im Emulator) */
class ProbeActivity : Activity() {
    private lateinit var host: AppWidgetHost

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Prefs(this).apply { baseUrl = intent.getStringExtra("base"); token = "cdu_probe" }
        if (intent.hasExtra("push")) { // Push-Anmeldung wie über den Knopf in den Einstellungen
            CoroutineScope(Dispatchers.Main).launch {
                try { Push.enable(applicationContext); Log.i("casadu-probe", "push an") } catch (e: Exception) { Log.e("casadu-probe", "push Fehler: ${e.message}", e) }
            }
            return
        }
        host = AppWidgetHost(applicationContext, 4711)
        val manager = AppWidgetManager.getInstance(this)
        val id = host.allocateAppWidgetId()
        val bound = manager.bindAppWidgetIdIfAllowed(id, ComponentName(this, TimelineWidgetReceiver::class.java))
        Log.i("casadu-probe", "bound=$bound")
        if (!bound) return
        val w = 370
        val h = 620
        val view = host.createView(applicationContext, id, manager.getAppWidgetInfo(id))
        view.updateAppWidgetSize(Bundle(), w, h, w, h)
        val px = resources.displayMetrics.density
        val root = FrameLayout(this).apply { setBackgroundColor(0xFF6B7F99.toInt()) }
        root.addView(view, FrameLayout.LayoutParams((w * px).toInt(), (h * px).toInt(), Gravity.CENTER))
        setContentView(root)
    }

    override fun onStart() { super.onStart(); if (::host.isInitialized) host.startListening() }
    override fun onStop() { super.onStop(); if (::host.isInitialized) host.stopListening() }
}
