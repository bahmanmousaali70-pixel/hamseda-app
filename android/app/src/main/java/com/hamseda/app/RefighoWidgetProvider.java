package com.refigho.app;

import android.Manifest;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;

public class RefighoWidgetProvider extends AppWidgetProvider {
    private static final String ACTION_TOGGLE_VOICE = "com.refigho.app.widget.TOGGLE_VOICE";
    private static final String ACTION_WIDGET = "com.refigho.app.widget.OPEN";
    private static final int REQUEST_OPEN = 8101;
    private static final int REQUEST_VOICE = 8102;

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) updateWidget(context, manager, id);
    }

    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, RefighoWidgetProvider.class));
        for (int id : ids) updateWidget(context, manager, id);
    }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null) return;
        if (!ACTION_TOGGLE_VOICE.equals(intent.getAction())) return;
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String state = prefs.getString("wake_service_state", "stopped");
        boolean active = "preparing".equals(state) || "listening".equals(state);
        if (active) {
            WakeWordForegroundService.stop(context);
        } else {
            boolean mic = Build.VERSION.SDK_INT < 23 || context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            boolean assistant = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || RoozhayeNativePlugin.isAssistantRoleHeld(context);
            if (mic && assistant) WakeWordForegroundService.start(context, prefs.getString("assistant_name", "رفیقو"));
            else {
                Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                if (launch == null) launch = new Intent(context, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                context.startActivity(launch);
            }
        }
        refreshAll(context);
        new Handler(Looper.getMainLooper()).postDelayed(() -> refreshAll(context), 700);
    }

    private static PendingIntent widgetAction(Context c, String action, int request) {
        Intent quickAction = new Intent(c, WidgetQuickActionActivity.class);
        quickAction.setAction(ACTION_WIDGET + "." + action);
        quickAction.putExtra("action", action);
        quickAction.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, request, quickAction, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void updateWidget(Context c, AppWidgetManager manager, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.refigho_widget);
        SharedPreferences prefs = c.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String state = prefs.getString("wake_service_state", "stopped");
        boolean active = "preparing".equals(state) || "listening".equals(state);
        String status = "listening".equals(state) ? "دستیار صوتی رفیقو: روشن و آماده شنیدن"
                : "preparing".equals(state) ? "دستیار صوتی رفیقو: در حال آماده‌سازی"
                : "error".equals(state) ? "دستیار صوتی رفیقو: خطا؛ برای تلاش دوباره لمس کن"
                : "دستیار صوتی رفیقو: خاموش";
        v.setTextViewText(R.id.refigho_widget_status, status);
        v.setTextViewText(R.id.refigho_widget_voice, active ? "خاموش کردن دستیار صوتی رفیقو" : "روشن کردن دستیار صوتی رفیقو");

        SharedPreferences reminderPrefs = c.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String nextReminderTitle = reminderPrefs.getString("widget_next_reminder_title", "");
        String nextReminderTime = reminderPrefs.getString("widget_next_reminder_time", "");
        String reminderSummary = nextReminderTitle.isEmpty()
                ? "هنوز یادآوری ثبت نشده"
                : nextReminderTitle + (nextReminderTime.isEmpty() ? "" : " · " + nextReminderTime);
        v.setTextViewText(R.id.refigho_widget_reminder_details, reminderSummary);
        SharedPreferences media = c.getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        String widgetFeedback = media.getString("last_widget_action", "");
        v.setTextViewText(R.id.refigho_widget_feedback, widgetFeedback);

        Intent toggle = new Intent(c, RefighoWidgetProvider.class);
        toggle.setAction(ACTION_TOGGLE_VOICE);
        v.setOnClickPendingIntent(R.id.refigho_widget_voice, PendingIntent.getBroadcast(c, REQUEST_VOICE, toggle, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        v.setOnClickPendingIntent(R.id.refigho_widget_add, widgetAction(c, "add", 8114));
        v.setOnClickPendingIntent(R.id.refigho_widget_reminder_add, widgetAction(c, "reminder", 8115));
        v.setOnClickPendingIntent(R.id.refigho_widget_sync, widgetAction(c, "sync", 8116));
        manager.updateAppWidget(id, v);
    }
}