package com.refigho.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import org.json.JSONArray;
import org.json.JSONObject;

public class WidgetMediaPlaybackService extends Service {
    public static final String ACTION_PLAY = "com.refigho.app.widget.MEDIA_PLAY";
    public static final String ACTION_STOP = "com.refigho.app.widget.MEDIA_STOP";
    public static final String EXTRA_MODE = "mode";
    private static final String CHANNEL = "refigho_widget_media";
    private static final int NOTIFICATION_ID = 4821;
    private MediaPlayer player;
    private String mode = "music";
    private boolean prepared = false;
    private String title = "رفیقو";

    @Override public void onCreate() { super.onCreate(); createChannel(); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_STOP : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopPlayback(); stopForeground(true); stopSelf(); return START_NOT_STICKY;
        }
        String requestedMode = intent == null || intent.getStringExtra(EXTRA_MODE) == null ? "music" : intent.getStringExtra(EXTRA_MODE);
        if (player != null && prepared && requestedMode.equals(mode)) {
            if (player.isPlaying()) player.pause(); else player.start();
            setPlaybackState(player.isPlaying());
            updateNotification();
            return START_NOT_STICKY;
        }
        mode = requestedMode;
        playFromSavedQueue();
        return START_NOT_STICKY;
    }

    private void playFromSavedQueue() {
        SharedPreferences prefs = getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        String json = prefs.getString("radio".equals(mode) ? "radio_queue" : "music_queue", "[]");
        try {
            JSONArray queue = new JSONArray(json);
            if (queue.length() == 0) { stopSelf(); return; }
            JSONObject item = queue.getJSONObject(0);
            String url = item.optString("url", "");
            title = item.optString("title", "رفیقو");
            if (url.isEmpty()) { stopSelf(); return; }
            stopPlayback();
            startForeground(NOTIFICATION_ID, buildNotification("در حال آماده‌سازی: " + title));
            player = new MediaPlayer();
            player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            prepared = false;
            player.setOnPreparedListener(mp -> { prepared = true; mp.start(); setPlaybackState(true); updateNotification(); });
            player.setOnErrorListener((mp, what, extra) -> { stopPlayback(); stopForeground(true); stopSelf(); return true; });
            player.setDataSource(url);
            player.prepareAsync();
        } catch (Exception error) { stopPlayback(); stopForeground(true); stopSelf(); }
    }

    private void stopPlayback() {
        if (player != null) {
            try { player.setOnPreparedListener(null); player.stop(); } catch (Exception ignored) {}
            try { player.reset(); player.release(); } catch (Exception ignored) {}
            player = null;
        }
        prepared = false;
        setPlaybackState(false);
    }

    private void setPlaybackState(boolean playing) {
        getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE).edit()
                .putBoolean("playing", playing).putString("active_mode", mode).apply();
        RefighoWidgetProvider.refreshAll(this);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "پخش رسانه رفیقو", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("کنترل پخش موسیقی و رادیو از ویجت");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String text) {
        Intent stop = new Intent(this, WidgetMediaPlaybackService.class).setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(this, 4822, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle("رفیقو · " + ("radio".equals(mode) ? "رادیو" : "موسیقی"))
                .setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
                .addAction(android.R.drawable.ic_media_pause, "توقف", stopPending).build();
    }

    private void updateNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(title));
    }

    @Override public void onDestroy() { stopPlayback(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}