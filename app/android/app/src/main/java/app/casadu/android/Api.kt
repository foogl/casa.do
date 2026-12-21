package app.casadu.android

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class ApiException(message: String, val status: Int = 0) : IOException(message)

object Api {
    private fun normalize(url: String): String {
        var u = url.trim().trimEnd('/')
        if (!u.startsWith("http://") && !u.startsWith("https://")) u = "https://$u"
        return u
    }

    private suspend fun request(
        base: String,
        path: String,
        method: String = "GET",
        token: String? = null,
        body: JSONObject? = null,
        cookies: String? = null,
        connectMs: Int = 8000,
        readMs: Int = 20000,
    ): JSONObject = withContext(Dispatchers.IO) {
        val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = connectMs
            readTimeout = readMs
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "casadu-android/${BuildConfig.VERSION_NAME}")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
            if (cookies != null) {
                setRequestProperty("Cookie", cookies)
                setRequestProperty("X-Requested-With", "homeapp") // Schutz gegen CSRF in casadu
            }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { if (text.isBlank()) JSONObject() else JSONObject(text) } catch (e: Exception) { null }
            if (code !in 200..299) throw ApiException(json?.optString("error")?.takeIf { it.isNotBlank() } ?: "Fehler $code", code)
            json ?: throw ApiException("Unter dieser Adresse antwortet kein casa.do")
        } finally {
            conn.disconnect()
        }
    }

    /** Prüft, ob unter der Adresse casadu läuft; liefert die bereinigte Adresse */
    suspend fun check(url: String): String {
        val base = normalize(url)
        val h = try { request(base, "/api/health", connectMs = 4000, readMs = 6000) } catch (e: ApiException) { throw e } catch (e: Exception) {
            throw ApiException("Keine Verbindung: ${e.message ?: e.javaClass.simpleName}")
        }
        if (h.optString("app") != "casadu") throw ApiException("Unter dieser Adresse läuft kein casa.do")
        return base
    }

    /** Timeline laden und zwischenspeichern */
    suspend fun refreshTimeline(context: Context): Timeline {
        val prefs = Prefs(context)
        val base = prefs.baseUrl ?: throw ApiException("Nicht eingerichtet")
        val token = prefs.token ?: throw ApiException("Bitte die casa.do-App öffnen und anmelden", 401)
        try {
            val json = request(base, "/api/app/timeline?days=${prefs.days}&chores=${prefs.choreScope}", token = token)
            prefs.timelineJson = json.toString()
            prefs.lastSync = System.currentTimeMillis()
            prefs.lastError = null
            return Timeline.parse(json)
        } catch (e: ApiException) {
            if (e.status == 401) {
                prefs.token = null // Schlüssel gelöscht oder abgelaufen: beim nächsten Öffnen der App neu koppeln
                prefs.lastError = "Bitte die casa.do-App öffnen und anmelden"
            } else {
                prefs.lastError = e.message
            }
            throw e
        } catch (e: Exception) {
            prefs.lastError = "Keine Verbindung zu casa.do"
            throw e
        }
    }

    /** Sofort-Abgleich mit Google anstoßen (serverseitig gedrosselt, wartet höchstens ~8 s) */
    suspend fun syncNow(context: Context) {
        val prefs = Prefs(context)
        val base = prefs.baseUrl ?: return
        val token = prefs.token ?: return
        try { request(base, "/api/sync/now", "POST", token, JSONObject(), readMs = 12000) } catch (_: Exception) { }
    }

    /** Aufgabe oder To-do erledigen */
    suspend fun complete(context: Context, type: String, id: String) {
        val prefs = Prefs(context)
        val base = prefs.baseUrl ?: return
        val token = prefs.token ?: return
        when (type) {
            "chore" -> request(base, "/api/chores/$id/complete", "POST", token, JSONObject())
            "todo" -> request(base, "/api/todos/$id/done", "POST", token, JSONObject().put("done", true))
        }
    }

    /** Mit der Sitzung der eingebetteten Ansicht einen eigenen Geräteschlüssel holen: (Schlüssel, Name) */
    suspend fun pairWithCookies(base: String, cookies: String, device: String): Pair<String, String> {
        val r = request(base, "/api/app/device", "POST", body = JSONObject().put("name", device), cookies = cookies)
        val token = r.optString("token")
        if (!token.startsWith("cdu_")) throw ApiException("Kein Schlüssel erhalten")
        return token to (r.optJSONObject("user")?.optString("name") ?: "")
    }

    private fun access(context: Context): Pair<String, String> {
        val prefs = Prefs(context)
        return (prefs.baseUrl ?: throw ApiException("Nicht eingerichtet")) to (prefs.token ?: throw ApiException("Bitte zuerst in casa.do anmelden"))
    }

    /** VAPID-Schlüssel dieses casadu (base64url, ohne Auffüllung) */
    suspend fun pushKey(context: Context): String {
        val (base, token) = access(context)
        return request(base, "/api/push", token = token).getString("publicKey").trimEnd('=')
    }

    /** Push-Abo melden; liefert die Kennung des Geräts bei casadu */
    suspend fun pushSubscribe(context: Context, subscription: JSONObject, device: String): String {
        val (base, token) = access(context)
        return request(base, "/api/push/subscribe", "POST", token, JSONObject().put("subscription", subscription).put("device", device)).getString("id")
    }

    suspend fun pushUnsubscribe(context: Context, endpoint: String) {
        try {
            val (base, token) = access(context)
            request(base, "/api/push/unsubscribe", "POST", token, JSONObject().put("endpoint", endpoint))
        } catch (_: Exception) { /* casadu entfernt das Gerät beim nächsten Versand von selbst */ }
    }

    /** Geräteschlüssel beim Abmelden löschen */
    suspend fun unpair(context: Context) {
        val prefs = Prefs(context)
        val base = prefs.baseUrl ?: return
        val token = prefs.token ?: return
        try { request(base, "/api/app/device", "DELETE", token) } catch (_: Exception) { }
    }
}
