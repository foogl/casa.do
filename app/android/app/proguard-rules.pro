# Capacitor
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }

# Glance erzeugt Widget-Aktionen (Abhaken, Aktualisieren) per Reflection über den leeren Konstruktor.
# Ohne diese Regel entfernt R8 den Konstruktor und die Knöpfe im Widget tun nichts.
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }
