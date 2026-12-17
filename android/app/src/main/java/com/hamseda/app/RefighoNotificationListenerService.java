package com.refigho.app;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Optional, user-enabled notification reader. Reads incoming notifications
 * aloud; while a social app is in the foreground it asks first with
 * read/skip buttons instead of speaking the content.
 */
public class RefighoNotificationListenerService extends NotificationListenerService {
    private static String lastKey = "";
    private static long lastAt = 0L;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || sbn.isOngoing()) return;
            String pkg = sbn.getPackageName();
            if (pkg == null || pkg.equals(getPackageName())) return;
            if ("android".equals(pkg) || pkg.startsWith("com.android.systemui")) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

            SharedPreferences prefs = getSharedPreferences("rmz_native_prefs", MODE_PRIVATE);
            if (!prefs.getBoolean("announce_notifications_enabled", false)) return;
            if (!RoozhayeNativePlugin.isAssistantRoleHeld(this)) return;

            Bundle extras = n.extras;
            if (extras == null) return;
            CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            if (textCs == null || textCs.length() == 0) textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
            String title = titleCs != null ? titleCs.toString().trim() : "";
            String text = textCs != null ? textCs.toString().trim() : "";
            if (title.isEmpty() && text.isEmpty()) return;
            if (text.length() > 300) text = text.substring(0, 300);

            String key = pkg + "|" + title + "|" + text;
            long now = System.currentTimeMillis();
            synchronized (RefighoNotificationListenerService.class) {
                if (key.equals(lastKey) && now - lastAt < 8000L) return;
                lastKey = key;
                lastAt = now;
            }

            boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
            String voiceName = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
            String appLabel = appLabel(pkg);
            String body = (title.isEmpty() ? "" : title + ". ") + text;

            if (ForegroundAppDetector.isSocialAppForeground(this)
                    || MediaPlaybackWatcher.shouldDeferSmsForVideo(this)) {
                SmsPromptActionReceiver.show(this, pkg, appLabel, body, "",
                        "اعلان جدید از " + appLabel + " رسید. بخونمش؟ ۱۰ ثانیه فرصت داری، با دکمه‌های اعلان انتخاب کن.");
                CallAnnouncerService.announcePrivate(getApplicationContext(),
                        "اعلان جدید", "اعلان جدید از " + appLabel + " رسید. بخونمش؟",
                        voiceName, isMale, 1);
                return;
            }

            CallAnnouncerService.announcePrivate(getApplicationContext(),
                    "اعلان جدید: " + appLabel,
                    "اعلان جدید از " + appLabel + ". " + SmsAnnouncementPolicy.spokenBody(this, body),
                    voiceName, isMale, 1);
        } catch (Exception ignored) {
        }
    }

    private String appLabel(String pkg) {
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception ignored) {
            return "یک برنامه";
        }
    }
}
