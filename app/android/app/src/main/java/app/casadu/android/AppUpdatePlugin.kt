package app.casadu.android

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Brücke zur Weboberfläche: window.Capacitor.Plugins.AppUpdate (siehe web/src/lib/appUpdate.js) */
@CapacitorPlugin(name = "AppUpdate")
class AppUpdatePlugin : Plugin() {
    private fun state() = JSObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("source", if (AppUpdater.fromPlayStore(context)) "play" else "direct")
        .put("phase", AppUpdater.phase.name.lowercase())
        .put("percent", AppUpdater.percent)
        .put("error", AppUpdater.error ?: "")

    @PluginMethod
    fun getState(call: PluginCall) = call.resolve(state())

    /** Update beginnen: Play Store öffnen oder APK laden und den Installationsdialog zeigen */
    @PluginMethod
    fun start(call: PluginCall) {
        activity.runOnUiThread {
            try {
                if (AppUpdater.fromPlayStore(context)) AppUpdater.openStore(activity) else AppUpdater.start(activity)
                call.resolve(state())
            } catch (e: Exception) {
                call.reject("Das Update lässt sich nicht starten.")
            }
        }
    }

    override fun handleOnResume() = AppUpdater.onResume(activity)
    override fun handleOnPause() = AppUpdater.onPause()
}
