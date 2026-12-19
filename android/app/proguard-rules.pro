# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# Myket Billing Client
-keep class ir.myket.billingclient.** { *; }
-keep interface ir.myket.billingclient.** { *; }
-keep class com.android.vending.billing.** { *; }
-keepclassmembers class ir.myket.billingclient.util.** {
    public <fields>;
    public <methods>;
}

# --- Release hardening (R8) ---

# Strip Android log calls from release builds: no Log.* output ships.
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
    public static int e(...);
    public static int wtf(...);
}

# Capacitor discovers plugin methods by reflection over annotations.
# NOTE: PluginMethod lives in com.getcapacitor, NOT com.getcapacitor.annotation.
# The wrong package here in 1.0.1669 made this rule a no-op.
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep public class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}

# App entry points are reached by name from the manifest, PendingIntents,
# WorkManager's stored work spec, widget providers and JS bridge calls.
# Renaming any of them is a runtime crash, so the whole app package stays.
-keep class com.refigho.app.** { *; }
-keep interface com.refigho.app.** { *; }

# WorkManager + AndroidX Startup instantiate initializers/workers by the
# class name stored in the manifest / work database after upgrades.
-keep class androidx.work.** { *; }
-keep interface androidx.work.** { *; }
-keep class androidx.startup.** { *; }
-keep class * extends androidx.work.ListenableWorker {
    <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Firebase Messaging is instantiated by name from the merged manifest and
# reflects over its own components; keep it whole.
-keep class com.google.firebase.** { *; }
-keep interface com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# Delta patching: ApkDeltaPatcher uses Commons Compress BZip2. Compress
# loads compressor implementations and helpers reflectively, and a stripped
# class surfaces as NoClassDefFoundError (an Error, not an Exception) in the
# middle of a delta download, killing the whole process.
-keep class org.apache.commons.compress.** { *; }
-keep interface org.apache.commons.compress.** { *; }
-keep class org.apache.commons.lang3.** { *; }
-keep class org.apache.commons.io.** { *; }
-dontwarn org.apache.commons.compress.**
-dontwarn org.apache.commons.lang3.**
-dontwarn org.apache.commons.io.**

# JNI / reflection-heavy native stacks: sherpa-onnx (via JNA) and Vosk.
# JNA maps Java fields to native structs by reflection, so field names in
# every Structure subclass must survive untouched.
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class com.sun.jna.** { *; }
-keep interface com.sun.jna.** { *; }
-keep class * extends com.sun.jna.Structure { *; }
-keep class * extends com.sun.jna.Union { *; }
-keepclassmembers class * extends com.sun.jna.Structure {
    public <fields>;
}
# JNA references java.awt (desktop-only, absent on Android, never called);
# without this R8 fails with "Missing class java.awt.Component".
-dontwarn java.awt.**
-dontwarn javax.**
-keep class org.vosk.** { *; }
-keep interface org.vosk.** { *; }
-keepclassmembers class * {
    native <methods>;
}

# Kotlin runtime/metadata used by the offline TTS code. R8 full mode must
# not strip @Metadata or rename kotlin.* internals reached reflectively.
-keep class kotlin.** { *; }
-keep interface kotlin.** { *; }
-keep class kotlinx.** { *; }
-keep interface kotlinx.** { *; }
-keepattributes RuntimeVisibleAnnotations,RuntimeInvisibleAnnotations
-dontwarn kotlinx.coroutines.**
-dontwarn kotlin.**

# Standard Android reflection contracts.
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}
-keepclassmembers class * implements android.os.Parcelable {
    public static final android.os.Parcelable$Creator CREATOR;
}
-keepclassmembers class * implements java.io.Serializable {
    static final long serialVersionUID;
    private static final java.io.ObjectStreamField[] serialPersistentFields;
    !static !transient <fields>;
    private void writeObject(java.io.ObjectOutputStream);
    private void readObject(java.io.ObjectInputStream);
    java.lang.Object writeReplace();
    java.lang.Object readResolve();
}
-keep class * extends android.app.Activity { *; }
-keep class * extends android.app.Service { *; }
-keep class * extends android.content.BroadcastReceiver { *; }
-keep class * extends android.content.ContentProvider { *; }
-keep class * extends android.appwidget.AppWidgetProvider { *; }
