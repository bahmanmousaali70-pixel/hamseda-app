package com.refigho.app;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.os.Build;
import android.os.Process;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Detects whether a social/messaging app is in the foreground (usage access, opt-in). */
public final class ForegroundAppDetector {
    private static final Set<String> SOCIAL_PACKAGES = new HashSet<>(Arrays.asList(
            "com.instagram.android", "com.twitter.android", "com.zhiliaoapp.musically",
            "com.ss.android.ugc.trill", "org.telegram.messenger", "org.telegram.messenger.web",
            "com.whatsapp", "com.whatsapp.w4b", "ir.eitaa.messenger", "org.bale.messenger",
            "ir.soroush.messenger", "com.facebook.katana", "com.facebook.orca",
            "com.snapchat.android", "com.linkedin.android", "com.pinterest",
            "com.google.android.youtube", "app.revanced.android.youtube"
    ));

    private ForegroundAppDetector() {}

    public static boolean hasUsageAccess(Context context) {
        try {
            AppOpsManager ops = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                            Process.myUid(), context.getPackageName())
                    : ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                            Process.myUid(), context.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static String foregroundPackage(Context context) {
        if (!hasUsageAccess(context)) return null;
        try {
            UsageStatsManager usm = (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return null;
            long now = System.currentTimeMillis();
            UsageEvents events = usm.queryEvents(now - 120_000L, now);
            UsageEvents.Event event = new UsageEvents.Event();
            String lastForeground = null;
            long lastTime = 0L;
            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                int resumedType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? UsageEvents.Event.ACTIVITY_RESUMED
                        : UsageEvents.Event.MOVE_TO_FOREGROUND;
                if (event.getEventType() == resumedType
                        && event.getTimeStamp() >= lastTime) {
                    lastTime = event.getTimeStamp();
                    lastForeground = event.getPackageName();
                }
            }
            return lastForeground;
        } catch (Exception ignored) {
            return null;
        }
    }

    public static boolean isSocialAppForeground(Context context) {
        String pkg = foregroundPackage(context);
        return pkg != null && SOCIAL_PACKAGES.contains(pkg);
    }

    public static boolean isSocialPackage(String pkg) {
        return pkg != null && SOCIAL_PACKAGES.contains(pkg);
    }
}
