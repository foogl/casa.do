package app.casadu.android

import android.Manifest
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Spracheingabe für die Eingabefelder: window.Capacitor.Plugins.CasaduSpeech (siehe web/src/lib/speech.js).
 * Die eingebettete Ansicht kann keine Web-Spracherkennung, deshalb nutzt die App die des Handys (SpeechRecognizer).
 * Ereignisse: "partial" {text}, "final" {text}, "error" {error}, "end".
 */
@CapacitorPlugin(name = "CasaduSpeech", permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")])
class SpeechPlugin : Plugin() {
    private var recognizer: SpeechRecognizer? = null

    @PluginMethod
    fun available(call: PluginCall) {
        call.resolve(JSObject().put("available", SpeechRecognizer.isRecognitionAvailable(context)))
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (!SpeechRecognizer.isRecognitionAvailable(context)) return call.reject("Auf diesem Handy ist keine Spracherkennung verfügbar.")
        if (getPermissionState("microphone") != PermissionState.GRANTED) requestPermissionForAlias("microphone", call, "afterPermission")
        else listen(call)
    }

    @PermissionCallback
    fun afterPermission(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) listen(call)
        else call.reject("Mikrofon nicht erlaubt", "not-allowed")
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        activity.runOnUiThread {
            recognizer?.stopListening()
            call.resolve()
        }
    }

    private fun listen(call: PluginCall) {
        val lang = call.getString("lang") ?: "de-DE"
        activity.runOnUiThread {
            destroy()
            val r = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = r
            r.setRecognitionListener(object : RecognitionListener {
                override fun onPartialResults(partial: Bundle?) = emit("partial", partial)
                override fun onResults(results: Bundle?) {
                    emit("final", results)
                    finish()
                }
                override fun onError(error: Int) {
                    val code = when (error) {
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                        SpeechRecognizer.ERROR_CLIENT -> "aborted"
                        else -> "failed"
                    }
                    notifyListeners("error", JSObject().put("error", code))
                    finish()
                }
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            try {
                r.startListening(intent)
                call.resolve()
            } catch (e: Exception) {
                destroy()
                call.reject("Spracheingabe fehlgeschlagen")
            }
        }
    }

    private fun emit(event: String, bundle: Bundle?) {
        val text = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
        notifyListeners(event, JSObject().put("text", text))
    }

    private fun finish() {
        notifyListeners("end", JSObject())
        activity.runOnUiThread { destroy() }
    }

    private fun destroy() {
        recognizer?.destroy()
        recognizer = null
    }

    override fun handleOnPause() {
        recognizer?.cancel()
        if (recognizer != null) finish()
    }

    override fun handleOnDestroy() = destroy()
}
