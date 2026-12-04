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
    private static final String ACTION_MEDIA = "com.refigho.app.widget.MEDIA_CONTROL";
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
        if (ACTION_MEDIA.equals(intent.getAction())) {
            String mode = intent.getStringExtra("mode");
            String command = intent.getStringExtra("command");
            Intent service = new Intent(context, WidgetMediaPlaybackService.class);
            service.setAction(WidgetMediaPlaybackService.ACTION_CONTROL);
            service.putExtra(WidgetMediaPlaybackService.EXTRA_MODE, "radio".equals(mode) ? "radio" : "music");
            service.putExtra(WidgetMediaPlaybackService.EXTRA_COMMAND, command == null ? "play" : command);
            try {
                if ("stop".equals(command)) {
                    context.stopService(service);
                    SharedPreferences media = context.getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
                    media.edit().putBoolean("playing", false).putString("active_mode", mode).apply();
                    refreshAll(context);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(service);
                } else {
                    context.startService(service);
                }
            } catch (Exception ignored) {}
            return;
        }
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

    private static PendingIntent mediaAction(Context c, String mode, String command, int request) {
        Intent i = new Intent(c, RefighoWidgetProvider.class);
        i.setAction(ACTION_MEDIA);
        i.putExtra("mode", mode);
        i.putExtra("command", command);
        return PendingIntent.getBroadcast(c, request, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent widgetAction(Context c, String action, int request) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) launch = new Intent(c, MainActivity.class);
        launch.setClass(c, MainActivity.class);
        launch.setAction(ACTION_WIDGET + "." + action);
        launch.putExtra("refigho_widget_action", action);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, request, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void bindMedia(RemoteViews v, Context c, String mode) {
        boolean music = "music".equals(mode);
        int play = music ? R.id.refigho_widget_music : R.id.refigho_widget_radio;
        int prev = music ? R.id.refigho_widget_music_prev : R.id.refigho_widget_radio_prev;
        int next = music ? R.id.refigho_widget_music_next : R.id.refigho_widget_radio_next;
        int stop = music ? R.id.refigho_widget_music_stop : R.id.refigho_widget_radio_stop;
        v.setOnClickPendingIntent(prev, mediaAction(c, mode, "previous", music ? 8121 : 8125));
        v.setOnClickPendingIntent(play, mediaAction(c, mode, "play", music ? 8111 : 8112));
        v.setOnClickPendingIntent(next, mediaAction(c, mode, "next", music ? 8122 : 8126));
        v.setOnClickPendingIntent(stop, mediaAction(c, mode, "stop", music ? 8123 : 8127));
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

        SharedPreferences media = c.getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        String activeMode = media.getString("active_mode", "");
        boolean playing = media.getBoolean("playing", false);
        String musicTitle = media.getString("music_title", "آماده پخش از کتابخانه موسیقی");
        String radioTitle = media.getString("radio_title", "آماده پخش ایستگاه‌های رادیویی");
        v.setTextViewText(R.id.refigho_widget_music_details, musicTitle);
        v.setTextViewText(R.id.refigho_widget_radio_details, radioTitle);
        v.setTextViewText(R.id.refigho_widget_music, playing && "music".equals(activeMode) ? "مکث" : "پخش");
        v.setTextViewText(R.id.refigho_widget_radio, playing && "radio".equals(activeMode) ? "مکث" : "پخش");
        bindMedia(v, c, "music");
        bindMedia(v, c, "radio");

        Intent toggle = new Intent(c, RefighoWidgetProvider.class);
        toggle.setAction(ACTION_TOGGLE_VOICE);
        v.setOnClickPendingIntent(R.id.refigho_widget_voice, PendingIntent.getBroadcast(c, REQUEST_VOICE, toggle, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        v.setOnClickPendingIntent(R.id.refigho_widget_add, widgetAction(c, "add", 8114));
        v.setOnClickPendingIntent(R.id.refigho_widget_sync, widgetAction(c, "sync", 8116));
        manager.updateAppWidget(id, v);
    }
}