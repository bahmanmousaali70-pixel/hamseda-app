package com.refigho.app;

import android.Manifest;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.widget.RemoteViews;

public class RefighoWidgetProvider extends AppWidgetProvider {
    private static final String ACTION_TOGGLE_VOICE = "com.refigho.app.widget.TOGGLE_VOICE";
    private static final int REQUEST_OPEN = 8101;
    private static final int REQUEST_VOICE = 8102;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) updateWidget(context, manager, widgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || !ACTION_TOGGLE_VOICE.equals(intent.getAction())) return;

        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("wake_word_enabled", false);
        if (enabled) {
            WakeWordForegroundService.stop(context);
        } else {
            boolean microphoneGranted = Build.VERSION.SDK_INT < 23
                    || context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            boolean assistantSelected = RoozhayeNativePlugin.isAssistantRoleHeld(context);
            if (microphoneGranted && assistantSelected) {
                WakeWordForegroundService.start(context, prefs.getString("assistant_name", "رفیقو"));
            } else {
                // Permission and default-assistant setup must happen in the app's guided flow.
                Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                if (launch == null) launch = new Intent(context, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                context.startActivity(launch);
            }
        }
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new android.content.ComponentName(context, RefighoWidgetProvider.class));
        for (int id : ids) updateWidget(context, manager, id);
    }

    private void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.refigho_widget);
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        boolean voiceEnabled = prefs.getBoolean("wake_word_enabled", false);
        views.setTextViewText(R.id.refigho_widget_status,
                voiceEnabled ? "دستیار صوتی: گوش‌به‌زنگ" : "دستیار صوتی: آماده");
        views.setTextViewText(R.id.refigho_widget_voice,
                voiceEnabled ? "خاموش کردن شنود" : "فعال‌سازی صوتی");

        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(context, REQUEST_OPEN, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.refigho_widget_open, openPending);

        Intent toggle = new Intent(context, RefighoWidgetProvider.class);
        toggle.setAction(ACTION_TOGGLE_VOICE);
        PendingIntent voicePending = PendingIntent.getBroadcast(context, REQUEST_VOICE, toggle,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.refigho_widget_voice, voicePending);
        manager.updateAppWidget(widgetId, views);
    }
}
