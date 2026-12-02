package com.refigho.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;

import java.util.Calendar;
import java.util.Locale;

public class ScheduleAlarmReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "rmz_schedule_alarm_channel";
    public static final String ACTION_STOP_SPEECH = "com.refigho.app.SCHEDULE_STOP_SPEECH";

    private static String getTodayKey() {
        Calendar cal = Calendar.getInstance();
        return String.format(
                Locale.US,
                "%04d-%02d-%02d",
                cal.get(Calendar.YEAR),
                cal.get(Calendar.MONTH) + 1,
                cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        try {
            handleAlarmReceive(context, intent);
        } catch (Throwable ignored) {
        }
    }

    private void handleAlarmReceive(Context context, Intent intent) {
        if (ACTION_STOP_SPEECH.equals(intent.getAction())) {
            CallAnnouncerService.stopActive(context.getApplicationContext());
            int notificationId = intent.getIntExtra("notification_id", 0);
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && notificationId != 0) manager.cancel(notificationId);
            return;
        }

        String scheduleId = intent.getStringExtra("schedule_id");
        String title = intent.getStringExtra("title");
        String spokenText = intent.getStringExtra("spoken_text");
        String days = intent.getStringExtra("days");
        boolean isMale = intent.getBooleanExtra("is_male", false);
        String voiceName = intent.getStringExtra("voice_name");
        boolean autoOpen = intent.getBooleanExtra("auto_open", false);
        long oneTimeAt = intent.getLongExtra("one_time_at", 0L);

        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        boolean allowAutoOpen = autoOpen && prefs.getBoolean("auto_open_morning_enabled", true);

        if (matchesDay(days)) {
            String safeId = scheduleId != null ? scheduleId : "alarm";
            String todayKey = getTodayKey();
            String firedKey = "fired_today_" + safeId;
            long now = System.currentTimeMillis();
            long lastFiredMs = prefs.getLong("fired_ms_" + todayKey + "_" + safeId, 0L);
            boolean alreadyFiredToday = todayKey.equals(prefs.getString(firedKey, ""));

            // Prevent duplicate alarm execution (whether OS re-delivered OR WebView already played today)
            if (alreadyFiredToday || (now - lastFiredMs < 45000L)) {
                ScheduleAlarmHelper.rescheduleAll(context);
                return;
            }
            SharedPreferences.Editor firedEditor = prefs.edit()
                    .putString(firedKey, todayKey)
                    .putLong("fired_ms_" + todayKey + "_" + safeId, now);
            if (oneTimeAt > 0L) {
                firedEditor.putBoolean("one_time_fired_" + safeId, true);
            }
            firedEditor.commit();

            postHighPriorityNotification(
                    context,
                    safeId,
                    title,
                    spokenText,
                    allowAutoOpen
            );

            if (allowAutoOpen) {
                try {
                    boolean canOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context);
                    if (canOverlay) {
                        Intent launch = new Intent(context, MainActivity.class);
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        launch.putExtra("playSchedule", safeId);
                        context.startActivity(launch);
                    }
                } catch (Exception ignored) {
                }
            }

            boolean announceSchedules = prefs.getBoolean("announce_schedules_enabled", true);
            if (announceSchedules && spokenText != null && !spokenText.trim().isEmpty()) {
                if (voiceName != null && !voiceName.trim().isEmpty()) {
                    CallAnnouncerService.announce(
                            context,
                            title != null ? title : "رفیقو",
                            spokenText,
                            voiceName.trim(),
                            isMale,
                            1,
                            false
                    );
                } else {
                    CallAnnouncerService.announce(
                            context,
                            title != null ? title : "رفیقو",
                            spokenText,
                            isMale,
                            1,
                            false
                    );
                }
            }
        }

        // Schedule next day's alarm automatically
        ScheduleAlarmHelper.rescheduleAll(context);
    }

    private boolean matchesDay(String days) {
        if (days == null || "daily".equals(days)) return true;
        int dow = Calendar.getInstance().get(Calendar.DAY_OF_WEEK);
        boolean isIranWeekend = (dow == Calendar.THURSDAY || dow == Calendar.FRIDAY);
        return "weekends".equals(days) ? isIranWeekend : !isIranWeekend;
    }

    private void postHighPriorityNotification(Context context, String id, String title, String body, boolean fullScreen) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "پیام‌های صبحگاهی و یادآورهای روزانه",
                    NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("اعلان‌های خودکار پیام صبحگاهی و اهداف رفیقو");
            nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra("playSchedule", id);
        PendingIntent pi = PendingIntent.getActivity(
                context,
                Math.abs(id.hashCode()),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int notificationId = Math.abs(id.hashCode());
        Intent stopIntent = new Intent(context, ScheduleAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_SPEECH);
        stopIntent.putExtra("notification_id", notificationId);
        PendingIntent stopPi = PendingIntent.getBroadcast(
                context,
                id.hashCode() ^ 0x5f3759df,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle(title != null ? title : "رفیقو")
                .setContentText(body != null ? body : "زمان یادآور روزانه فرا رسید")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setAutoCancel(false)
                .addAction(R.drawable.ic_stat_rmz, "توقف صدا", stopPi)
                .setContentIntent(pi);

        try {
            RemoteViews compactView = new RemoteViews(context.getPackageName(), R.layout.notification_reminder);
            compactView.setTextViewText(R.id.reminder_prompt_title, title != null ? title : "رفیقو؛ زمان یادآوری رسیده");
            compactView.setTextViewText(R.id.reminder_prompt_subtitle, body != null ? body : "برای قطع صدا، دکمه زیر را بزن");
            compactView.setOnClickPendingIntent(R.id.reminder_prompt_stop, stopPi);

            RemoteViews expandedView = new RemoteViews(context.getPackageName(), R.layout.notification_reminder);
            expandedView.setTextViewText(R.id.reminder_prompt_title, title != null ? title : "رفیقو؛ زمان یادآوری رسیده");
            expandedView.setTextViewText(R.id.reminder_prompt_subtitle, body != null ? body : "برای قطع صدا، دکمه زیر را بزن");
            expandedView.setOnClickPendingIntent(R.id.reminder_prompt_stop, stopPi);

            builder.setCustomContentView(compactView)
                    .setCustomBigContentView(expandedView)
                    .setCustomHeadsUpContentView(compactView)
                    .setStyle(new NotificationCompat.DecoratedCustomViewStyle());
        } catch (Throwable ignored) {
        }

        if (fullScreen) {
            builder.setFullScreenIntent(pi, true);
        }

        try {
            nm.notify(notificationId, builder.build());
        } catch (Throwable ignored) {
        }
    }
}
