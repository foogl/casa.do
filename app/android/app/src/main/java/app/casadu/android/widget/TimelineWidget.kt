package app.casadu.android.widget

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.actionParametersOf
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.currentState
import androidx.glance.state.GlanceStateDefinition
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.casadu.android.MainActivity
import app.casadu.android.Prefs
import app.casadu.android.R
import app.casadu.android.SettingsActivity
import app.casadu.android.Timeline
import app.casadu.android.TimelineItem
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

private val DANGER = ColorProvider(Color(0xFFDC2626))
private val GERMAN = Locale.GERMAN

private sealed class Entry(val key: Long) {
    class Header(val title: String, val sub: String, val today: Boolean) : Entry(("h" + title + sub).hashCode().toLong())
    class Item(val day: String, val item: TimelineItem) : Entry(("i" + day + item.type + item.id).hashCode().toLong())
    class Empty(val text: String) : Entry(("e" + text).hashCode().toLong())
}

private data class WidgetState(
    val configured: Boolean,
    val paired: Boolean,
    val timeline: Timeline?,
    val error: String?,
    val lastSync: Long,
)

class TimelineWidget : GlanceAppWidget() {
    override val sizeMode: SizeMode = SizeMode.Exact

    // Der Widget-Status enthält nur einen Zeitstempel. Ändert er sich, zeichnet Glance neu und liest dabei
    // die aktuellen Daten (vorher wurden sie nur beim Start der Sitzung gelesen und blieben veraltet).
    override val stateDefinition: GlanceStateDefinition<*> = PreferencesGlanceStateDefinition

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            val stamp = currentState(STAMP) ?: 0L
            val state = loadState(context, stamp)
            GlanceTheme { Content(context, state) }
        }
    }

    companion object {
        val STAMP = longPreferencesKey("stamp")

        /** Alle Widgets mit den gespeicherten Daten neu zeichnen */
        suspend fun refreshAll(context: Context) {
            val ids = GlanceAppWidgetManager(context).getGlanceIds(TimelineWidget::class.java)
            for (id in ids) {
                updateAppWidgetState(context, PreferencesGlanceStateDefinition, id) { p ->
                    p.toMutablePreferences().apply { this[STAMP] = System.nanoTime() }
                }
                TimelineWidget().update(context, id)
            }
        }
    }
}

@Suppress("UNUSED_PARAMETER")
private fun loadState(context: Context, stamp: Long): WidgetState {
    val prefs = Prefs(context)
    val timeline = prefs.timelineJson?.let { try { Timeline.parse(JSONObject(it)) } catch (_: Exception) { null } }
    return WidgetState(prefs.baseUrl != null, prefs.token != null, timeline, prefs.lastError, prefs.lastSync)
}

private fun openApp(context: Context, path: String = "/") =
    actionStartActivity(
        Intent(context, MainActivity::class.java)
            .putExtra("path", path)
            .setData(android.net.Uri.parse("casadu://open$path")) // eindeutig je Ziel
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    )

private fun parseColor(hex: String): ColorProvider = try {
    ColorProvider(Color(android.graphics.Color.parseColor(hex)))
} catch (_: Exception) {
    ColorProvider(Color(0xFF6366F1))
}

private fun dayTitle(date: String): String = try {
    LocalDate.parse(date).format(DateTimeFormatter.ofPattern("EEEE, d. MMMM", GERMAN))
} catch (_: Exception) { date }

private fun shortDate(date: String): String = try {
    LocalDate.parse(date).format(DateTimeFormatter.ofPattern("EEE, d. MMM", GERMAN))
} catch (_: Exception) { date }

@Composable
private fun Content(context: Context, s: WidgetState) {
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(22.dp)
            .background(GlanceTheme.colors.widgetBackground)
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        when {
            !s.configured -> Hint(context, "casa.do einrichten", "Tippe hier und gib die Adresse deines casa.do ein.", settings = true)
            !s.paired -> Hint(context, "Anmelden", s.error ?: "Öffne casa.do und melde dich an, dann erscheinen hier deine Termine und Aufgaben.")
            s.timeline == null -> Hint(context, "Lädt …", s.error ?: "Die Timeline wird geladen.")
            else -> TimelineView(context, s.timeline, s)
        }
    }
}

@Composable
private fun Hint(context: Context, title: String, text: String, settings: Boolean = false) {
    val action = if (settings) actionStartActivity(Intent(context, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) else openApp(context)
    Column(modifier = GlanceModifier.fillMaxSize().clickable(action), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 16.sp, fontWeight = FontWeight.Bold))
        Spacer(GlanceModifier.height(4.dp))
        Text(text, style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 13.sp))
    }
}

@Composable
private fun TimelineView(context: Context, t: Timeline, s: WidgetState) {
    // Kopfzeile: Datum, Hinweis (überfällig / Fehler / Stand), Aktualisieren, App öffnen
    Row(modifier = GlanceModifier.fillMaxWidth().padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = GlanceModifier.defaultWeight().clickable(openApp(context, "/kalender"))) {
            Text(dayTitle(t.today), maxLines = 1, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 15.sp, fontWeight = FontWeight.Bold))
            val sub = when {
                s.error != null -> s.error
                t.overdue > 0 -> "${t.overdue} überfällig"
                else -> null
            }
            if (sub != null) Text(sub, maxLines = 1, style = TextStyle(color = DANGER, fontSize = 12.sp))
        }
        Box(modifier = GlanceModifier.size(36.dp).clickable(actionRunCallback<RefreshAction>()), contentAlignment = Alignment.Center) {
            Image(ImageProvider(R.drawable.ic_refresh), "Aktualisieren", modifier = GlanceModifier.size(20.dp), colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant))
        }
        Box(modifier = GlanceModifier.size(36.dp).cornerRadius(18.dp).background(GlanceTheme.colors.primaryContainer).clickable(openApp(context, "/aufgaben#todos")), contentAlignment = Alignment.Center) {
            Image(ImageProvider(R.drawable.ic_add), "Neu", modifier = GlanceModifier.size(20.dp), colorFilter = ColorFilter.tint(GlanceTheme.colors.onPrimaryContainer))
        }
    }

    val entries = buildList {
        for (d in t.days) {
            val isToday = d.date == t.today
            val title = d.label
            val sub = if (title == "Heute" || title == "Morgen") shortDate(d.date) else ""
            if (!isToday) add(Entry.Header(title, sub, false)) else add(Entry.Header("Heute", if (d.items.isEmpty()) "" else "${d.items.size}", true))
            if (isToday && d.items.isEmpty()) add(Entry.Empty("Nichts mehr offen für heute"))
            d.items.forEach { add(Entry.Item(d.date, it)) }
        }
    }

    LazyColumn(modifier = GlanceModifier.fillMaxSize()) {
        items(entries, itemId = { it.key }) { e ->
            when (e) {
                is Entry.Header -> DayHeader(e)
                is Entry.Empty -> Text(e.text, modifier = GlanceModifier.padding(start = 4.dp, top = 2.dp, bottom = 6.dp), style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 13.sp))
                is Entry.Item -> ItemRow(context, e.item)
            }
        }
    }
}

@Composable
private fun DayHeader(h: Entry.Header) {
    Row(modifier = GlanceModifier.fillMaxWidth().padding(top = if (h.today) 2.dp else 10.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(h.title, style = TextStyle(color = if (h.today) GlanceTheme.colors.primary else GlanceTheme.colors.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Bold))
        if (h.sub.isNotBlank()) {
            Text("  ·  ${h.sub}", style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp))
        }
    }
}

@Composable
private fun ItemRow(context: Context, i: TimelineItem) {
    // Alle Einträge gleich hoch, egal ob ein- oder zweizeilig, mit oder ohne Kästchen. 38dp reichen für zwei Zeilen;
    // bei größerer Systemschrift wächst die Höhe mit.
    val height = (38 * context.resources.configuration.fontScale.coerceAtLeast(1f)).dp
    Row(modifier = GlanceModifier.fillMaxWidth().height(height), verticalAlignment = Alignment.CenterVertically) {
        Row(
            modifier = GlanceModifier.defaultWeight().height(height).clickable(openApp(context, i.open)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Links bei allen Einträgen: Uhrzeit, sonst „ganzt.“
            Column(modifier = GlanceModifier.width(42.dp)) {
                if (i.time != null) {
                    Text(i.time, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 12.sp, fontWeight = FontWeight.Medium))
                    if (i.endTime != null) Text(i.endTime, style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp))
                } else {
                    Text(if (i.endTime != null) "" else "ganzt.", style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 10.sp))
                }
            }
            Box(modifier = GlanceModifier.width(4.dp).height(30.dp).cornerRadius(2.dp).background(parseColor(i.color))) {}
            Spacer(GlanceModifier.width(8.dp))
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(i.title, maxLines = 1, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 14.sp, fontWeight = FontWeight.Medium))
                if (i.subtitle.isNotBlank()) {
                    Text(
                        i.subtitle, maxLines = 1,
                        style = TextStyle(color = if (i.overdue) DANGER else GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp),
                    )
                }
            }
        }
        // Rechts: Kästchen zum Abhaken, nur bei Aufgaben und To-dos
        if (i.completable) {
            // Etwas Abstand nach rechts, damit es nicht mit dem Scrollen kollidiert
            Box(
                modifier = GlanceModifier.width(48.dp).height(height).padding(end = 10.dp)
                    .clickable(actionRunCallback<CompleteAction>(actionParametersOf(KeyType to i.type, KeyId to i.id))),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    ImageProvider(R.drawable.ic_checkbox), "Erledigt",
                    modifier = GlanceModifier.size(24.dp),
                    colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant),
                )
            }
        }
    }
}
