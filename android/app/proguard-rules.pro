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
-keepattributes *Annotation*
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.annotation.PluginMethod <methods>;
}

# WorkManager instantiates workers by stored class name after upgrades;
# renaming the worker would orphan already-scheduled update checks.
-keep class com.refigho.app.GithubUpdateWorker { *; }

# JNI / reflection-heavy native stacks: sherpa-onnx (via JNA) and Vosk.
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keep class com.sun.jna.** { *; }
# JNA references java.awt (desktop-only, absent on Android, never called);
# without this R8 fails with "Missing class java.awt.Component".
-dontwarn java.awt.**
-keep class org.vosk.** { *; }
-keepclassmembers class * {
    native <methods>;
}

# Kotlin coroutines/metadata used by the offline TTS code.
-keepattributes Signature, InnerClasses, EnclosingMethod
-dontwarn kotlinx.coroutines.**

# Settings crash guard: manifest/plugin/service entry points must never be renamed.
-keep class com.refigho.app.** { *; }
-keep class kotlin.** { *; }
-keep class kotlinx.** { *; }
