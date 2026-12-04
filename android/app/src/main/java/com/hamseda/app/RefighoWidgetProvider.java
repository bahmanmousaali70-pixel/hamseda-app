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
    private static final String ACTION_MEDIA_PLAY = "com.refigho.app.widget.PLAY_MEDIA";
    private static final String ACTION_MEDIA_STOP = "com.refigho.app.widget.STOP_MEDIA";
    private static final int REQUEST_OPEN = 8101;
    private static final int REQUEST_VOICE = 8102;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) updateWidget(context, manager, widgetId);
    }

    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, RefighoWidgetProvider.class));
        for (int id : ids) updateWidget(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null) return;
        if (ACTION_MEDIA_PLAY.equals(intent.getAction())) {
            String mode = intent.getStringExtra("mode");
            Intent service = new Intent(context, WidgetMediaPlaybackService.class);
            service.setAction(WidgetMediaPlaybackService.ACTION_PLAY);
            service.putExtra(WidgetMediaPlaybackService.EXTRA_MODE, "radio".equals(mode) ? "radio" : "music");
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(service);
                else context.startService(service);
            } catch (Exception ignored) {}
            return;
        }
        if (ACTION_MEDIA_STOP.equals(intent.getAction())) {
            Intent service = new Intent(context, WidgetMediaPlaybackService.class);
            try { context.stopService(service); } catch (Exception ignored) {}
            return;
        }
        if (!ACTION_TOGGLE_VOICE.equals(intent.getAction())) return;
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String serviceState = prefs.getString("wake_service_state", "stopped");
        boolean serviceActive = "preparing".equals(serviceState) || "listening".equals(serviceState);
        if (serviceActive) {
            WakeWordForegroundService.stop(context);
        } else {
            boolean microphoneGranted = Build.VERSION.SDK_INT < 23 || context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            boolean assistantSelected = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || RoozhayeNativePlugin.isAssistantRoleHeld(context);
            if (microphoneGranted && assistantSelected) WakeWordForegroundService.start(context, prefs.getString("assistant_name", "رفیقو"));
            else {
                Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                if (launch == null) launch = new Intent(context, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                context.startActivity(launch);
            }
        }
        refreshAll(context);
        // Starting a foreground service is asynchronous; refresh again after it records its state.
        new Handler(Looper.getMainLooper()).postDelayed(() -> refreshAll(context), 700);
    }

    private static PendingIntent mediaAction(Context context, String mode, int requestCode) {
        Intent play = new Intent(context, RefighoWidgetProvider.class);
        play.setAction(ACTION_MEDIA_PLAY);
        play.putExtra("mode", mode);
        return PendingIntent.getBroadcast(context, requestCode, play, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent stopMediaAction(Context context) {
        Intent stop = new Intent(context, RefighoWidgetProvider.class);
        stop.setAction(ACTION_MEDIA_STOP);
        return PendingIntent.getBroadcast(context, 8115, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent widgetAction(Context context, String action, int requestCode) {
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) launch = new Intent(context, MainActivity.class);
        launch.setClass(context, MainActivity.class);
        launch.setAction(ACTION_WIDGET + "." + action);
        launch.putExtra("refigho_widget_action", action);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, requestCode, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.refigho_widget);
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String serviceState = prefs.getString("wake_service_state", "stopped");
        boolean voiceEnabled = "preparing".equals(serviceState) || "listening".equals(serviceState);
        String status = "listening".equals(serviceState) ? "دستیار صوتی: فعال و آماده شنیدن"
                : "preparing".equals(serviceState) ? "دستیار صوتی: در حال آماده‌سازی"
                : "error".equals(serviceState) ? "دستیار صوتی: نیازمند تلاش دوباره"
                : "دستیار صوتی: خاموش";
        views.setTextViewText(R.id.refigho_widget_status, status);
        views.setTextViewText(R.id.refigho_widget_voice, voiceEnabled ? "قطع کردن" : "وصل کردن");
        SharedPreferences mediaPrefs = context.getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        boolean mediaPlaying = mediaPrefs.getBoolean("playing", false);
        String activeMode = mediaPrefs.getString("active_mode", "");
        views.setTextViewText(R.id.refigho_widget_music, mediaPlaying && "music".equals(activeMode) ? "Ⅱ موسیقی" : "♫ موسیقی");
        views.setTextViewText(R.id.refigho_widget_radio, mediaPlaying && "radio".equals(activeMode) ? "Ⅱ رادیو" : "◉ رادیو");
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(context, REQUEST_OPEN, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.refigho_widget_music, mediaAction(context, "music", 8111));
        views.setOnClickPendingIntent(R.id.refigho_widget_radio, mediaAction(context, "radio", 8112));
        views.setOnClickPendingIntent(R.id.refigho_widget_stop, stopMediaAction(context));
        views.setOnClickPendingIntent(R.id.refigho_widget_buy, widgetAction(context, "buy", 8113));
        views.setOnClickPendingIntent(R.id.refigho_widget_add, widgetAction(context, "add", 8114));
        Intent toggle = new Intent(context, RefighoWidgetProvider.class);
        toggle.setAction(ACTION_TOGGLE_VOICE);
        PendingIntent voicePending = PendingIntent.getBroadcast(context, REQUEST_VOICE, toggle, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.refigho_widget_voice, voicePending);
        manager.updateAppWidget(widgetId, views);
    }
}
