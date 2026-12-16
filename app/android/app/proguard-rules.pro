# Capacitor
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }

# Glance erzeugt Widget-Aktionen (Abhaken, Aktualisieren) per Reflection über den leeren Konstruktor.
# Ohne diese Regel entfernt R8 den Konstruktor und die Knöpfe im Widget tun nichts.
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }

# Tink (entschlüsselt Push-Nachrichten) verweist auf Klassen, die nur zum Bauen oder gar nicht gebraucht werden
-dontwarn com.google.errorprone.annotations.**
-dontwarn com.google.api.client.**
-dontwarn org.joda.time.**
-dontwarn javax.annotation.**
