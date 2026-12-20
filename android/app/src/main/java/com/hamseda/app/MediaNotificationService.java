package com.refigho.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Android media notification for in-app radio/music playback.
 *
 * A mediaPlayback foreground service owns a framework MediaSession and a
 * MediaStyle notification, so playback shows in the notification shade and
 * on the lock screen with artwork and prev/play-pause/next/stop controls,
 * and Bluetooth/headset media buttons route here too. The actual player
 * stays in RoozhayeNativePlugin (native MediaPlayer) or the WebView
 * <audio> element (fallback); this service only displays state and forwards
 * control actions to the plugin through {@link ControlListener}.
 */
public class MediaNotificationService extends Service {
    public static final String ACTION_UPDATE = "com.refigho.app.media.UPDATE";
    public static final String ACTION_CLEAR = "com.refigho.app.media.CLEAR";
    public static final String ACTION_CONTROL = "com.refigho.app.media.CONTROL";
    public static final String EXTRA_COMMAND = "command";
    public static final String EXTRA_POSITION_MS = "positionMs";

    private static final String CHANNEL_ID = "refigho_media_player";
    private static final int NOTIFICATION_ID = 7010;

    public interface ControlListener {
        void onMediaControl(String action, String mode, long positionMs);
    }

    private static volatile ControlListener controlListener;

    public static void setControlListener(ControlListener listener) {
        controlListener = listener;
    }

    // Display state, written by the plugin/JS sync and read by the service.
    // All writes happen on the main thread except artwork completion, which
    // posts back to main before touching the notification.
    private static String stateMode = "music";
    private static String stateTitle = "";
    private static String stateArtist = "";
    private static String stateAlbum = "";
    private static String stateArtworkUrl = "";
    private static Bitmap stateArtwork = null;
    private static boolean statePlaying = false;
    private static boolean stateLoading = false;
    private static long statePositionMs = 0;
    private static long stateDurationMs = -1;
    private static boolean stateActive = false;

    private MediaSession mediaSession;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    /** Show/refresh the media notification. Safe to call from main thread. */
    public static void show(Context context, String mode, String title, String artist,
                            String album, String artworkUrl, boolean playing, boolean loading,
                            long positionMs, long durationMs) {
        stateMode = "radio".equals(mode) ? "radio" : "music";
        stateTitle = title == null ? "" : title.trim();
        stateArtist = artist == null ? "" : artist.trim();
        stateAlbum = album == null ? "" : album.trim();
        String nextArtwork = artworkUrl == null ? "" : artworkUrl.trim();
        if (!nextArtwork.equals(stateArtworkUrl)) {
            stateArtworkUrl = nextArtwork;
            stateArtwork = null;
        }
        statePlaying = playing;
        stateLoading = loading;
        statePositionMs = Math.max(0, positionMs);
        stateDurationMs = durationMs;
        stateActive = true;
        Intent intent = new Intent(context, MediaNotificationService.class).setAction(ACTION_UPDATE);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception ignored) {
            // Background FGS start can be refused on newer Android when the
            // app is not visible; playback itself must never crash over it.
        }
    }

    /** Remove the media notification and stop the foreground service. */
    public static void clear(Context context) {
        stateActive = false;
        statePlaying = false;
        stateLoading = false;
        try {
            context.startService(new Intent(context, MediaNotificationService.class).setAction(ACTION_CLEAR));
        } catch (Exception ignored) {
            // Service may not be running; nothing to clear.
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        mediaSession = new MediaSession(this, "RefighoMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { dispatch("play", 0); }
            @Override public void onPause() { dispatch("pause", 0); }
            @Override public void onStop() { dispatch("stop", 0); }
            @Override public void onSkipToNext() { dispatch("next", 0); }
            @Override public void onSkipToPrevious() { dispatch("previous", 0); }
            @Override public void onSeekTo(long pos) { dispatch("seek", pos); }
        }, mainHandler);
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_UPDATE : intent.getAction();
        if (ACTION_CLEAR.equals(action) || !stateActive) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_CONTROL.equals(action)) {
            String command = intent.getStringExtra(EXTRA_COMMAND);
            long positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0);
            if (command != null) dispatch(command, positionMs);
            // Keep the foreground notification up while the action settles;
            // the plugin/JS sync refreshes or clears it right after.
            startForegroundCompat(buildNotification());
            return START_NOT_STICKY;
        }
        startForegroundCompat(buildNotification());
        maybeLoadArtwork();
        return START_NOT_STICKY;
    }

    private void dispatch(String action, long positionMs) {
        ControlListener listener = controlListener;
        if (listener != null) {
            listener.onMediaControl(action, stateMode, positionMs);
        }
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            // Notification permission / FGS type refusal must not kill playback.
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                try { manager.notify(NOTIFICATION_ID, notification); } catch (Exception ignoredAgain) {}
            }
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "پخش موزیک و رادیو رفیقو", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("کنترل پخش موزیک و رادیو از نوار اعلان و صفحه قفل");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(false);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private PendingIntent controlIntent(String command, int requestCode) {
        Intent intent = new Intent(this, MediaNotificationService.class)
                .setAction(ACTION_CONTROL)
                .putExtra(EXTRA_COMMAND, command);
        return PendingIntent.getService(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification buildNotification() {
        updateMediaSession();

        Intent openApp = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 7011, openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String title = stateTitle.isEmpty()
                ? ("radio".equals(stateMode) ? "رادیو رفیقو" : "موزیک رفیقو")
                : stateTitle;
        String artist = stateArtist.isEmpty()
                ? ("radio".equals(stateMode) ? "پخش زنده • رفیقو" : "رفیقو")
                : stateArtist;
        String text = stateLoading ? "در حال اتصال… · " + artist : artist;

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        builder.setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle(title)
                .setContentText(text)
                .setSubText("radio".equals(stateMode) ? "رادیو" : "موزیک")
                .setContentIntent(contentIntent)
                .setDeleteIntent(controlIntent("stop", 7016))
                .setOngoing(statePlaying || stateLoading)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(R.drawable.ic_media_previous, "قبلی", controlIntent("previous", 7012))
                .addAction(statePlaying ? R.drawable.ic_media_pause : R.drawable.ic_media_play,
                        statePlaying ? "مکث" : "پخش", controlIntent(statePlaying ? "pause" : "play", 7013))
                .addAction(R.drawable.ic_media_next, "بعدی", controlIntent("next", 7014))
                .addAction(R.drawable.ic_media_stop, "توقف", controlIntent("stop", 7015));
        if (stateArtwork != null) builder.setLargeIcon(stateArtwork);
        if (mediaSession != null) {
            builder.setStyle(new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2));
        }
        return builder.build();
    }

    private void updateMediaSession() {
        if (mediaSession == null) return;
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, stateTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, stateArtist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, stateAlbum)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, stateDurationMs);
        if (stateArtwork != null) {
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, stateArtwork);
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, stateArtwork);
        }
        mediaSession.setMetadata(metadata.build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        if ("music".equals(stateMode) && stateDurationMs > 0) {
            actions |= PlaybackState.ACTION_SEEK_TO;
        }
        int playbackState = stateLoading
                ? PlaybackState.STATE_BUFFERING
                : statePlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(playbackState, statePositionMs,
                        statePlaying ? 1.0f : 0.0f, SystemClock.elapsedRealtime())
                .build());
        mediaSession.setActive(true);
    }

    private void maybeLoadArtwork() {
        final String url = stateArtworkUrl;
        if (url.isEmpty() || stateArtwork != null) return;
        if (!url.startsWith("http://") && !url.startsWith("https://")) return;
        new Thread(() -> {
            Bitmap bitmap = downloadArtwork(url);
            if (bitmap == null) return;
            mainHandler.post(() -> {
                if (!stateActive || !url.equals(stateArtworkUrl)) return;
                stateArtwork = bitmap;
                startForegroundCompat(buildNotification());
            });
        }, "refigho-media-artwork").start();
    }

    private Bitmap downloadArtwork(String url) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("User-Agent", "Refigho/2.0");
            if (connection.getResponseCode() < 200 || connection.getResponseCode() >= 300) return null;
            try (InputStream input = connection.getInputStream()) {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                byte[] bytes = readAll(input);
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                int sample = 1;
                while (bounds.outWidth / (sample * 2) >= 512 && bounds.outHeight / (sample * 2) >= 512) {
                    sample *= 2;
                }
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inSampleSize = sample;
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private byte[] readAll(InputStream input) throws Exception {
        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        int total = 0;
        while ((read = input.read(buffer)) >= 0) {
            total += read;
            if (total > 4 * 1024 * 1024) break;
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
