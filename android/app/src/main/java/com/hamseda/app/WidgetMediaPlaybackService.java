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
    public static final String ACTION_CONTROL = "com.refigho.app.widget.MEDIA_CONTROL";
    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_COMMAND = "command";
    private static final String CHANNEL = "refigho_widget_media";
    private static final int NOTIFICATION_ID = 4821;
    private MediaPlayer player;
    private String mode = "music";
    private boolean prepared = false;
    private String title = "رفیقو";
    private String artist = "";
    private String fallbackUrl = "";
    private boolean fallbackAttempted = false;
    private JSONArray queue = new JSONArray();
    private int index = 0;

    @Override public void onCreate() { super.onCreate(); createChannel(); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String requestedMode = intent == null ? mode : intent.getStringExtra(EXTRA_MODE);
        if (requestedMode != null) mode = "radio".equals(requestedMode) ? "radio" : "music";
        String command = intent == null ? "play" : intent.getStringExtra(EXTRA_COMMAND);
        if (command == null) command = "play";
        if ("stop".equals(command)) {
            stopPlayback();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if ("previous".equals(command) || "next".equals(command)) {
            loadQueue();
            if (queue.length() == 0) { publishDetails("فهرست پخش خالی است"); return START_NOT_STICKY; }
            index = Math.floorMod(index + ("next".equals(command) ? 1 : -1), queue.length());
            playCurrent();
            return START_NOT_STICKY;
        }
        if (player != null && prepared && mode.equals(getSavedMode())) {
            if (player.isPlaying()) player.pause(); else player.start();
            setPlaybackState(player.isPlaying());
            updateNotification();
            return START_NOT_STICKY;
        }
        loadQueue();
        if (queue.length() == 0) {
            publishDetails("موردی برای پخش پیدا نشد؛ برنامه را یک‌بار باز و فهرست را همگام کن");
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        playCurrent();
        return START_NOT_STICKY;
    }

    private String getSavedMode() {
        return getSharedPreferences("refigho_widget_media", MODE_PRIVATE).getString("active_mode", "");
    }

    private void loadQueue() {
        SharedPreferences p = getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        String key = "radio".equals(mode) ? "radio_queue" : "music_queue";
        try { queue = new JSONArray(p.getString(key, "[]")); } catch (Exception e) { queue = new JSONArray(); }
        index = Math.max(0, Math.min(p.getInt(mode + "_index", 0), Math.max(0, queue.length() - 1)));
    }

    private void playCurrent() {
        try {
            if (queue.length() == 0) { stopPlayback(); return; }
            JSONObject item = queue.getJSONObject(index);
            String url = item.optString("url", "").trim();
            fallbackUrl = item.optString("proxyUrl", "").trim();
            fallbackAttempted = false;
            title = item.optString("title", "بدون عنوان");
            artist = item.optString("artist", "");
            publishDetails(title + (artist.isEmpty() ? "" : " · " + artist));
            if (url.isEmpty()) throw new IllegalStateException("آدرس پخش خالی است");
            startForeground(NOTIFICATION_ID, buildNotification("در حال آماده‌سازی: " + title));
            prepareUrl(url);
        } catch (Exception error) {
            failCurrentPlayback();
        }
    }

    private void prepareUrl(String source) throws Exception {
        stopPlayerOnly();
        player = new MediaPlayer();
        player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
        player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
        prepared = false;
        player.setOnPreparedListener(mp -> {
            prepared = true;
            mp.start();
            setPlaybackState(true);
            updateNotification();
        });
        player.setOnCompletionListener(mp -> {
            if ("music".equals(mode) && queue.length() > 1) {
                index = (index + 1) % queue.length();
                playCurrent();
            } else {
                setPlaybackState(false);
                updateNotification();
            }
        });
        player.setOnErrorListener((mp, what, extra) -> {
            if (!fallbackAttempted && !fallbackUrl.isEmpty() && !fallbackUrl.equals(source)) {
                fallbackAttempted = true;
                publishDetails("تلاش دوباره برای پخش «" + title + "»");
                try {
                    prepareUrl(fallbackUrl);
                    return true;
                } catch (Exception ignored) {
                    // Fall through to the normal failure state.
                }
            }
            failCurrentPlayback();
            return true;
        });
        player.setDataSource(source);
        player.prepareAsync();
    }

    private void failCurrentPlayback() {
        publishDetails("پخش «" + title + "» ناموفق بود؛ قطعه یا ایستگاه دیگری را امتحان کن");
        stopPlayerOnly();
        setPlaybackState(false);
        stopForeground(true);
        stopSelf();
    }

    private void stopPlayerOnly() {
        if (player != null) {
            try { player.setOnPreparedListener(null); player.setOnCompletionListener(null); player.stop(); } catch (Exception ignored) {}
            try { player.reset(); player.release(); } catch (Exception ignored) {}
            player = null;
        }
        prepared = false;
    }

    private void stopPlayback() {
        stopPlayerOnly();
        setPlaybackState(false);
    }

    private void setPlaybackState(boolean playing) {
        SharedPreferences.Editor e = getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE).edit();
        e.putBoolean("playing", playing).putString("active_mode", mode).putInt(mode + "_index", index);
        e.apply();
        RefighoWidgetProvider.refreshAll(this);
    }

    private void publishDetails(String value) {
        SharedPreferences p = getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        p.edit().putString(mode + "_title", value).apply();
        RefighoWidgetProvider.refreshAll(this);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "پخش رسانه رفیقو", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("کنترل موسیقی و رادیو از ویجت");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String text) {
        Intent stop = new Intent(this, WidgetMediaPlaybackService.class).setAction(ACTION_CONTROL).putExtra(EXTRA_MODE, mode).putExtra(EXTRA_COMMAND, "stop");
        PendingIntent stopPending = PendingIntent.getService(this, 4822, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle("رفیقو · " + ("radio".equals(mode) ? "رادیو" : "موسیقی"))
                .setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
                .addAction(android.R.drawable.ic_media_pause, "توقف", stopPending).build();
    }

    private void updateNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(title + (artist.isEmpty() ? "" : " · " + artist)));
    }

    @Override public void onDestroy() { stopPlayback(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}