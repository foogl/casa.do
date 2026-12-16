package app.casadu.android

import android.content.Context
import android.content.SharedPreferences

/** Einstellungen und Zwischenspeicher der App (privat, nur diese App kann sie lesen) */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.applicationContext.getSharedPreferences("casadu", Context.MODE_PRIVATE)

    var baseUrl: String?
        get() = p.getString("baseUrl", null)
        set(v) = p.edit().putString("baseUrl", v).apply()

    /** Geräteschlüssel (cdu_…) fürs Widget, kommt beim Koppeln aus der angemeldeten Ansicht */
    var token: String?
        get() = p.getString("token", null)
        set(v) = p.edit().putString("token", v).apply()

    var userName: String?
        get() = p.getString("userName", null)
        set(v) = p.edit().putString("userName", v).apply()

    /** "mine" = nur meine + offene Haushaltsaufgaben, "all" = alle */
    var choreScope: String
        get() = p.getString("choreScope", "mine") ?: "mine"
        set(v) = p.edit().putString("choreScope", v).apply()

    var days: Int
        get() = p.getInt("days", 14)
        set(v) = p.edit().putInt("days", v).apply()

    var timelineJson: String?
        get() = p.getString("timeline", null)
        set(v) = p.edit().putString("timeline", v).apply()

    var lastSync: Long
        get() = p.getLong("lastSync", 0L)
        set(v) = p.edit().putLong("lastSync", v).apply()

    var lastError: String?
        get() = p.getString("lastError", null)
        set(v) = p.edit().putString("lastError", v).apply()

    /** Push: eingeschaltet, schon einmal gefragt, VAPID-Schlüssel des Servers, Abo und seine Kennung bei casadu (null = noch nicht gemeldet) */
    var pushOn: Boolean
        get() = p.getBoolean("pushOn", false)
        set(v) = p.edit().putBoolean("pushOn", v).apply()

    var pushAsked: Boolean
        get() = p.getBoolean("pushAsked", false)
        set(v) = p.edit().putBoolean("pushAsked", v).apply()

    var pushKey: String?
        get() = p.getString("pushKey", null)
        set(v) = p.edit().putString("pushKey", v).apply()

    var pushSubscription: String?
        get() = p.getString("pushSubscription", null)
        set(v) = p.edit().putString("pushSubscription", v).apply()

    var pushId: String?
        get() = p.getString("pushId", null)
        set(v) = p.edit().putString("pushId", v).apply()

    fun signOut() {
        p.edit().remove("token").remove("userName").remove("timeline").remove("lastSync").remove("lastError").remove("pushAsked").apply()
    }

    fun forgetServer() {
        p.edit().clear().apply()
    }
}
