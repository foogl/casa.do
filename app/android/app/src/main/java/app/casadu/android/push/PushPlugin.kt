package app.casadu.android.push

import android.Manifest
import app.casadu.android.Prefs
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Brücke zur Weboberfläche: window.Capacitor.Plugins.CasaduPush (siehe web/src/lib/push.js) */
@CapacitorPlugin(name = "CasaduPush", permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")])
class PushPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private fun state() = JSObject()
        .put("supported", Push.supported(context))
        .put("active", Push.active(context))
        .put("id", Prefs(context).pushId ?: "")

    @PluginMethod
    fun getState(call: PluginCall) = call.resolve(state())

    @PluginMethod
    fun enable(call: PluginCall) {
        Prefs(context).pushAsked = true
        if (Push.needsPermission(context)) requestPermissionForAlias("notifications", call, "afterPermission") else register(call)
    }

    @PermissionCallback
    fun afterPermission(call: PluginCall) = register(call)

    private fun register(call: PluginCall) {
        scope.launch {
            try {
                Push.enable(context)
                call.resolve(state())
            } catch (e: Exception) {
                call.reject(e.message ?: "Benachrichtigungen lassen sich nicht einschalten.")
            }
        }
    }

    @PluginMethod
    fun disable(call: PluginCall) {
        scope.launch {
            Push.disable(context)
            call.resolve(state())
        }
    }

    override fun handleOnDestroy() = scope.cancel()
}
