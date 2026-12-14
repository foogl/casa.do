package app.casadu.android

import org.json.JSONObject

data class TimelineItem(
    val type: String,          // event | chore | todo
    val id: String,
    val title: String,
    val subtitle: String,
    val allDay: Boolean,
    val time: String?,
    val endTime: String?,
    val color: String,
    val overdue: Boolean,
    val open: String,
) {
    val completable get() = type == "chore" || type == "todo"
}

data class TimelineDay(val date: String, val label: String, val items: List<TimelineItem>)

data class Timeline(val today: String, val overdue: Int, val days: List<TimelineDay>) {
    /** Ohne ein Element (sofort nach dem Abhaken, bevor der Server antwortet) */
    fun without(type: String, id: String) = copy(
        days = days.map { d -> d.copy(items = d.items.filterNot { it.type == type && it.id == id }) },
        overdue = days.firstOrNull()?.items?.count { it.overdue && !(it.type == type && it.id == id) } ?: 0,
    )

    companion object {
        fun parse(j: JSONObject): Timeline {
            val days = j.optJSONArray("days")
            val list = mutableListOf<TimelineDay>()
            for (i in 0 until (days?.length() ?: 0)) {
                val d = days!!.getJSONObject(i)
                val arr = d.optJSONArray("items")
                val items = mutableListOf<TimelineItem>()
                for (k in 0 until (arr?.length() ?: 0)) {
                    val it = arr!!.getJSONObject(k)
                    items += TimelineItem(
                        type = it.optString("type"),
                        id = it.optString("id"),
                        title = it.optString("title"),
                        subtitle = it.optString("subtitle"),
                        allDay = it.optBoolean("allDay", true),
                        time = it.optString("time").takeIf { s -> s.isNotBlank() && s != "null" },
                        endTime = it.optString("endTime").takeIf { s -> s.isNotBlank() && s != "null" },
                        color = it.optString("color", "#6366f1"),
                        overdue = it.optBoolean("overdue"),
                        open = it.optString("open", "/"),
                    )
                }
                list += TimelineDay(d.optString("date"), d.optString("label"), items)
            }
            return Timeline(j.optString("today"), j.optInt("overdue"), list)
        }

        fun toJson(t: Timeline): String {
            val o = JSONObject().put("today", t.today).put("overdue", t.overdue)
            val days = org.json.JSONArray()
            for (d in t.days) {
                val items = org.json.JSONArray()
                for (i in d.items) items.put(
                    JSONObject().put("type", i.type).put("id", i.id).put("title", i.title).put("subtitle", i.subtitle)
                        .put("allDay", i.allDay).put("time", i.time ?: "").put("endTime", i.endTime ?: "")
                        .put("color", i.color).put("overdue", i.overdue).put("open", i.open),
                )
                days.put(JSONObject().put("date", d.date).put("label", d.label).put("items", items))
            }
            return o.put("days", days).toString()
        }
    }
}
