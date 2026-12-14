package app.casadu.android

import android.app.Application
import app.casadu.android.widget.RefreshWorker

class CasaduApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (Prefs(this).token != null) RefreshWorker.schedule(this)
    }
}
