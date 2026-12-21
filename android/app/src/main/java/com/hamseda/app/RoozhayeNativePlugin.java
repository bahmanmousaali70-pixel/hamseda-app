package com.refigho.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.DownloadManager;
import android.app.NotificationManager;
import android.app.role.RoleManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.net.Uri;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.telecom.TelecomManager;
import android.telephony.SmsManager;
import android.util.Base64;
import android.webkit.URLUtil;

import org.json.JSONArray;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.SpeechService;

import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "RoozhayeNative", permissions = {
        @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION})
})
public class RoozhayeNativePlugin extends Plugin {
    private static final int PERM_REQ_CODE = 8841;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer activeRecognizer = null;
    private volatile SpeechService activeVoskService = null;
    private volatile Recognizer activeVoskRecognizer = null;
    private volatile Model activeVoskModel = null;
    private volatile Runnable pendingVoskTimeout = null;
    private volatile boolean voskCancelRequested = false;
    private MediaRecorder activeRecorder = null;
    private File activeRecorderTempFile = null;
    // Native media playback (radio/music). All fields below are touched only
    // on the main thread: every nativeMedia* method posts to mainHandler, so
    // play/pause/stop calls keep their order and MediaPlayer callbacks land
    // on a Looper thread.
    private MediaPlayer nativeMediaPlayer = null;
    private String nativeMediaMode = "";
    private String nativeMediaUrl = "";
    private int nativeMediaGeneration = 0;
    private PluginCall nativeMediaPendingCall = null;
    private Runnable nativeMediaTimeoutRunnable = null;
    private boolean nativeMediaPlaying = false;
    private boolean nativeMediaPrepared = false;
    // Media notification metadata for the current native item; the JS sync
    // (nativeMediaUpdateNotification) refreshes the same notification for
    // web-fallback playback, so both paths look identical in the shade.
    private String nativeMediaTitle = "";
    private String nativeMediaArtist = "";
    private String nativeMediaAlbum = "";
    private String nativeMediaArtworkUrl = "";
    private AudioFocusRequest nativeMediaFocusRequest = null;
    private boolean nativeMediaResumeOnFocusGain = false;
    private BroadcastReceiver nativeMediaNoisyReceiver = null;

    @Override
    public void load() {
        super.load();
        MediaNotificationService.setControlListener((action, mode, positionMs) ->
                mainHandler.post(() -> handleMediaNotificationControl(action, mode, positionMs)));
        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
            try {
                OfflinePersianTts.ensureDefaultInstalled(appCtx);
            } catch (Throwable ignored) {
                // Warmup is optional; an Error from native/TTS class loading
                // must never crash app startup.
            }
        }, "RefighoOfflineWarmup").start();
    }

    @PluginMethod
    public void getCurrentLocation(PluginCall call) {
        if (!hasLocationPermission()) {
            // پنجره مجوز اندروید باز می‌شود و پس از تأیید، همان درخواست ادامه پیدا می‌کند؛
            // کاربر مجبور نیست دوباره دکمه را بزند.
            requestPermissionForAlias("location", call, "handleLocationPermissionResult");
            return;
        }
        fetchCurrentLocation(call, true);
    }

    @PermissionCallback
    private void handleLocationPermissionResult(PluginCall call) {
        if (call == null) return;
        if (!hasLocationPermission()) {
            call.reject("برای آب‌وهوای موقعیت فعلی، مجوز مکان لازم است؛ اگر خواستی دوباره دکمه موقعیت من را بزن و گزینه «هنگام استفاده از برنامه» را انتخاب کن.", "LOCATION_PERMISSION_REQUIRED");
            return;
        }
        fetchCurrentLocation(call, true);
    }

    @ActivityCallback
    private void handleLocationSettingsResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;
        // نتیجه این صفحه روی خیلی از گوشی‌ها همیشه لغو برمی‌گردد، حتی وقتی کاربر
        // GPS را روشن کرده است؛ پس وضعیت واقعی ارائه‌دهنده‌ها را دوباره می‌خوانیم.
        fetchCurrentLocation(call, false);
    }

    private boolean hasLocationPermission() {
        Context ctx = getContext();
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isLocationProviderEnabled(LocationManager manager, String provider) {
        try {
            return manager.isProviderEnabled(provider);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void openLocationSettings(PluginCall call) {
        try {
            startActivityForResult(call, new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS), "handleLocationSettingsResult");
        } catch (Exception error) {
            call.reject("موقعیت مکانی گوشی خاموش است و پنجره روشن‌کردن GPS باز نشد؛ GPS را از تنظیمات گوشی روشن کن و دوباره دکمه موقعیت من را بزن.", "LOCATION_DISABLED");
        }
    }

    private void fetchCurrentLocation(PluginCall call, boolean allowSettingsPrompt) {
        Context ctx = getContext();
        boolean fine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!hasLocationPermission()) {
            call.reject("مجوز مکان فعال نیست؛ دوباره دکمه موقعیت من را بزن و مجوز مکان را تأیید کن.", "LOCATION_PERMISSION_REQUIRED");
            return;
        }
        LocationManager manager = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        if (manager == null) {
            call.reject("سرویس موقعیت مکانی این گوشی در دسترس نیست؛ نام شهر را دستی جست‌وجو کن.", "LOCATION_UNAVAILABLE");
            return;
        }
        boolean gpsEnabled = isLocationProviderEnabled(manager, LocationManager.GPS_PROVIDER);
        boolean networkEnabled = isLocationProviderEnabled(manager, LocationManager.NETWORK_PROVIDER);
        if (!gpsEnabled && !networkEnabled) {
            // GPS خاموش است: خودمان پنجره فعال‌سازی اندروید را باز می‌کنیم تا کاربر
            // همان‌جا روشنش کند و بعد از برگشت، موقعیت خودکار گرفته شود.
            if (allowSettingsPrompt) {
                openLocationSettings(call);
            } else {
                call.reject("GPS هنوز خاموش است؛ روشنش کن و دوباره دکمه موقعیت من را بزن، یا نام شهر را دستی جست‌وجو کن.", "LOCATION_DISABLED");
            }
            return;
        }

        // آخرین موقعیت شناخته‌شده از همه ارائه‌دهنده‌ها؛ تازه‌ترینشان انتخاب می‌شود.
        // قبلاً موقعیت کهنه GPS جلوی موقعیت تازه شبکه را می‌گرفت و بعد هم فقط از
        // GPS درخواست می‌شد که داخل ساختمان در مهلت جواب نمی‌داد.
        Location lastKnown = null;
        String[] lastKnownProviders = {
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
        };
        for (String provider : lastKnownProviders) {
            if (LocationManager.GPS_PROVIDER.equals(provider) && !fine) continue;
            if (!isLocationProviderEnabled(manager, provider)) continue;
            try {
                Location candidate = manager.getLastKnownLocation(provider);
                if (candidate != null && (lastKnown == null
                        || candidate.getElapsedRealtimeNanos() > lastKnown.getElapsedRealtimeNanos())) {
                    lastKnown = candidate;
                }
            } catch (Exception ignored) {
            }
        }
        if (lastKnown != null && System.currentTimeMillis() - lastKnown.getTime() < 10 * 60 * 1000) {
            resolveLocation(call, lastKnown);
            return;
        }

        // هم‌زمان از GPS و شبکه می‌خواهیم؛ هرکدام زودتر جواب داد همان برای
        // آب‌وهوا کافی است. موقعیت تقریبی شبکه داخل ساختمان هم سریع می‌رسد.
        final PluginCall saved = call;
        final Location staleFallback = lastKnown;
        final AtomicBoolean settled = new AtomicBoolean(false);
        final LocationListener listener = new LocationListener() {
            @Override public void onLocationChanged(Location location) {
                if (!settled.compareAndSet(false, true)) return;
                try { manager.removeUpdates(this); } catch (Exception ignored) {}
                mainHandler.removeCallbacksAndMessages(saved);
                resolveLocation(saved, location);
            }
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
        };
        int requested = 0;
        if (fine && gpsEnabled) {
            try {
                manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 0, 0, listener, Looper.getMainLooper());
                requested++;
            } catch (Exception ignored) {
            }
        }
        if (networkEnabled) {
            try {
                manager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 0, 0, listener, Looper.getMainLooper());
                requested++;
            } catch (Exception ignored) {
            }
        }
        if (requested == 0) {
            if (staleFallback != null) {
                resolveLocation(call, staleFallback);
            } else if (allowSettingsPrompt) {
                openLocationSettings(call);
            } else {
                call.reject("موقعیت پیدا نشد؛ کمی جابه‌جا شو یا نام شهر را دستی جست‌وجو کن.", "LOCATION_UNAVAILABLE");
            }
            return;
        }
        mainHandler.postAtTime(() -> {
            if (!settled.compareAndSet(false, true)) return;
            try { manager.removeUpdates(listener); } catch (Exception ignored) {}
            // اگر موقعیت تازه نرسید، آخرین موقعیت شناخته‌شده برای آب‌وهوا
            // بهتر از خطای قرمز است؛ فقط وقتی هیچ موقعیتی نیست خطا می‌دهیم.
            if (staleFallback != null
                    && System.currentTimeMillis() - staleFallback.getTime() < 24 * 60 * 60 * 1000) {
                resolveLocation(saved, staleFallback);
            } else {
                saved.reject("موقعیت پیدا نشد؛ اگر داخل ساختمان هستی کمی به پنجره نزدیک شو و دوباره بزن، یا نام شهر را دستی جست‌وجو کن.", "LOCATION_TIMEOUT");
            }
        }, saved, android.os.SystemClock.uptimeMillis() + 20000);
    }

    private void resolveLocation(PluginCall call, Location location) {
        JSObject result = new JSObject();
        result.put("latitude", location.getLatitude());
        result.put("longitude", location.getLongitude());
        call.resolve(result);
    }

    @PluginMethod
    public void syncWidgetMediaData(PluginCall call) {
        String musicJson = call.getString("musicJson", "[]");
        String radioJson = call.getString("radioJson", "[]");
        int musicIndex = call.getInt("musicIndex", -1);
        int radioIndex = call.getInt("radioIndex", -1);
        try {
            new org.json.JSONArray(musicJson);
            new org.json.JSONArray(radioJson);
            SharedPreferences.Editor editor = getContext().getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE)
                    .edit().putString("music_queue", musicJson).putString("radio_queue", radioJson);
            if (musicIndex >= 0) editor.putInt("music_index", musicIndex);
            if (radioIndex >= 0) editor.putInt("radio_index", radioIndex);
            editor.apply();
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("اطلاعات پخش ویجت معتبر نیست.", error);
        }
    }

    @PluginMethod
    public void setWidgetPairingData(PluginCall call) {
        String spaceId = call.getString("spaceId", "").trim();
        if (!spaceId.isEmpty() && !spaceId.matches("[A-Za-z0-9_-]{3,128}")) {
            call.reject("کد فضای مشترک معتبر نیست.");
            return;
        }
        getContext().getSharedPreferences("refigho_widget_pairing", Context.MODE_PRIVATE)
                .edit().putString("space_id", spaceId).apply();
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void consumeWidgetShoppingItems(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        String json = prefs.getString("pending_shopping_items", "[]");
        prefs.edit().putString("pending_shopping_items", "[]").apply();
        JSObject result = new JSObject();
        result.put("json", json);
        call.resolve(result);
    }

    @PluginMethod
    public void consumeWidgetReminders(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String json = prefs.getString("pending_widget_reminders", "[]");
        prefs.edit().putString("pending_widget_reminders", "[]").apply();
        JSObject result = new JSObject();
        result.put("json", json);
        call.resolve(result);
    }

    @PluginMethod
    public void playWidgetMedia(PluginCall call) {
        String mode = call.getString("mode", "music");
        Intent intent = new Intent(getContext(), WidgetMediaPlaybackService.class);
        intent.setAction(WidgetMediaPlaybackService.ACTION_CONTROL);
        intent.putExtra(WidgetMediaPlaybackService.EXTRA_COMMAND, "play");
        intent.putExtra(WidgetMediaPlaybackService.EXTRA_MODE, "radio".equals(mode) ? "radio" : "music");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(intent);
            else getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("شروع پخش مستقل ویجت ممکن نشد.", error);
        }
    }

    @PluginMethod
    public void stopWidgetMedia(PluginCall call) {
        Intent intent = new Intent(getContext(), WidgetMediaPlaybackService.class);
        intent.setAction(WidgetMediaPlaybackService.ACTION_CONTROL);
        intent.putExtra(WidgetMediaPlaybackService.EXTRA_COMMAND, "stop");
        try {
            getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("توقف پخش ویجت ناموفق بود.", error);
        }
    }

    // ---- Native media playback (radio + music) ----
    // The WebView <audio> element frequently never starts the gateway/radio
    // stream on the phone even though the gateway answers 200, so playback
    // runs in a real MediaPlayer here. Candidates arrive gateway-first; each
    // is tried with prepareAsync and a timeout, and the call resolves
    // ok:true only once playback has actually started, so the JS side can
    // fall back to web audio when every candidate fails (incl. HLS).

    // ---- Media notification (shade + lock screen) ----
    // The foreground MediaNotificationService displays state and forwards
    // its buttons / MediaSession callbacks here. Native playback is acted on
    // directly (works with the screen locked); next/previous and any action
    // while web <audio> owns playback are forwarded to JS, which owns the
    // playlist and the floating mini player state.

    private void showNativeMediaNotification(boolean playing, boolean loading) {
        long positionMs = 0;
        long durationMs = -1;
        if (nativeMediaPlayer != null && nativeMediaPrepared) {
            try { positionMs = Math.max(0, nativeMediaPlayer.getCurrentPosition()); } catch (Exception ignored) {}
            try { durationMs = nativeMediaPlayer.getDuration(); } catch (Exception ignored) {}
        }
        MediaNotificationService.show(getContext(), nativeMediaMode, nativeMediaTitle,
                nativeMediaArtist, nativeMediaAlbum, nativeMediaArtworkUrl,
                playing, loading, positionMs, durationMs);
    }

    private void clearNativeMediaNotification() {
        MediaNotificationService.clear(getContext());
    }

    /** JS sync entry point: same notification for web-fallback playback. */
    @PluginMethod
    public void nativeMediaUpdateNotification(PluginCall call) {
        final String mode = "radio".equals(call.getString("mode", "music")) ? "radio" : "music";
        final String title = call.getString("title", "");
        final String artist = call.getString("artist", "");
        final String album = call.getString("album", "");
        final String artworkUrl = call.getString("artworkUrl", "");
        final boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        final boolean loading = Boolean.TRUE.equals(call.getBoolean("loading", false));
        Integer positionObj = call.getInt("positionMs", 0);
        Integer durationObj = call.getInt("durationMs", -1);
        final long positionMs = Math.max(0, positionObj != null ? positionObj : 0);
        final long durationMs = durationObj != null ? durationObj : -1;
        mainHandler.post(() -> {
            // While the native player owns this mode it is the fresher
            // source for position/state; JS sync still refreshes metadata.
            if (nativeMediaPlayer != null && mode.equals(nativeMediaMode)) {
                nativeMediaTitle = title;
                nativeMediaArtist = artist;
                nativeMediaAlbum = album;
                nativeMediaArtworkUrl = artworkUrl;
                showNativeMediaNotification(nativeMediaPlaying, !nativeMediaPrepared && !nativeMediaPlaying);
            } else {
                MediaNotificationService.show(getContext(), mode, title, artist, album,
                        artworkUrl, playing, loading, positionMs, durationMs);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void nativeMediaClearNotification(PluginCall call) {
        mainHandler.post(() -> {
            clearNativeMediaNotification();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    private void handleMediaNotificationControl(String action, String mode, long positionMs) {
        boolean nativeHandled = false;
        String effectiveMode = nativeMediaPlayer != null && !nativeMediaMode.isEmpty()
                ? nativeMediaMode : mode;
        if ("pause".equals(action) && nativeMediaPlayer != null && nativeMediaPlaying) {
            try {
                nativeMediaPlayer.pause();
                nativeMediaPlaying = false;
                nativeHandled = true;
                showNativeMediaNotification(false, false);
            } catch (Exception ignored) {}
        } else if ("play".equals(action) && nativeMediaPlayer != null
                && nativeMediaPrepared && !nativeMediaPlaying) {
            requestNativeMediaAudioFocus();
            try {
                nativeMediaPlayer.start();
                nativeMediaPlaying = true;
                nativeHandled = true;
                showNativeMediaNotification(true, false);
            } catch (Exception ignored) {}
        } else if ("stop".equals(action) && nativeMediaPlayer != null) {
            nativeMediaGeneration++;
            supersedeNativeMediaPending("stopped");
            releaseNativeMediaPlayer();
            nativeMediaMode = "";
            abandonNativeMediaAudioFocus();
            clearNativeMediaNotification();
            nativeHandled = true;
        } else if ("seek".equals(action) && nativeMediaPlayer != null && nativeMediaPrepared) {
            try {
                nativeMediaPlayer.seekTo((int) Math.max(0, positionMs));
                nativeHandled = true;
                showNativeMediaNotification(nativeMediaPlaying, false);
            } catch (Exception ignored) {}
        }
        JSObject event = new JSObject();
        event.put("action", action);
        event.put("mode", effectiveMode);
        event.put("nativeHandled", nativeHandled);
        event.put("positionMs", positionMs);
        notifyListeners("nativeMediaControl", event);
    }

    private void requestNativeMediaAudioFocus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager == null) return;
            if (nativeMediaFocusRequest == null) {
                nativeMediaFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                .build())
                        .setOnAudioFocusChangeListener(change -> mainHandler.post(() -> {
                            if (change == AudioManager.AUDIOFOCUS_LOSS
                                    || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                                nativeMediaResumeOnFocusGain =
                                        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
                                                && nativeMediaPlaying;
                                if (nativeMediaPlayer != null && nativeMediaPlaying) {
                                    handleMediaNotificationControl("pause", nativeMediaMode, 0);
                                }
                            } else if (change == AudioManager.AUDIOFOCUS_GAIN
                                    && nativeMediaResumeOnFocusGain) {
                                nativeMediaResumeOnFocusGain = false;
                                handleMediaNotificationControl("play", nativeMediaMode, 0);
                            }
                        }))
                        .build();
            }
            audioManager.requestAudioFocus(nativeMediaFocusRequest);
            registerNativeMediaNoisyReceiver();
        } catch (Exception ignored) {
        }
    }

    private void abandonNativeMediaAudioFocus() {
        nativeMediaResumeOnFocusGain = false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            unregisterNativeMediaNoisyReceiver();
            return;
        }
        try {
            AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null && nativeMediaFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(nativeMediaFocusRequest);
            }
        } catch (Exception ignored) {
        }
        unregisterNativeMediaNoisyReceiver();
    }

    private void registerNativeMediaNoisyReceiver() {
        if (nativeMediaNoisyReceiver != null) return;
        nativeMediaNoisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                // Headphones unplugged / Bluetooth disconnected: pause like
                // every professional player instead of blasting the speaker.
                mainHandler.post(() -> {
                    if (nativeMediaPlayer != null && nativeMediaPlaying) {
                        handleMediaNotificationControl("pause", nativeMediaMode, 0);
                    }
                });
            }
        };
        try {
            getContext().registerReceiver(nativeMediaNoisyReceiver,
                    new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        } catch (Exception ignored) {
            nativeMediaNoisyReceiver = null;
        }
    }

    private void unregisterNativeMediaNoisyReceiver() {
        if (nativeMediaNoisyReceiver == null) return;
        try {
            getContext().unregisterReceiver(nativeMediaNoisyReceiver);
        } catch (Exception ignored) {
        }
        nativeMediaNoisyReceiver = null;
    }

    @PluginMethod
    public void nativeMediaPlay(PluginCall call) {
        final String mode = "radio".equals(call.getString("mode", "music")) ? "radio" : "music";
        final String title = call.getString("title", "");
        final String artist = call.getString("artist", "");
        final String album = call.getString("album", "");
        final String artworkUrl = call.getString("artworkUrl", "");
        Integer timeoutObj = call.getInt("timeoutMs", 12000);
        final int timeoutMs = Math.max(3000, Math.min(30000, timeoutObj != null ? timeoutObj : 12000));
        final List<String> urls = new ArrayList<>();
        JSArray input = call.getArray("urls");
        if (input != null) {
            for (int i = 0; i < input.length(); i++) {
                String url = input.optString(i, "").trim();
                if ((url.startsWith("http://") || url.startsWith("https://")) && !urls.contains(url)) {
                    urls.add(url);
                }
            }
        }
        mainHandler.post(() -> {
            int generation = ++nativeMediaGeneration;
            supersedeNativeMediaPending("superseded");
            releaseNativeMediaPlayer();
            nativeMediaMode = mode;
            nativeMediaTitle = title;
            nativeMediaArtist = artist;
            nativeMediaAlbum = album;
            nativeMediaArtworkUrl = artworkUrl;
            requestNativeMediaAudioFocus();
            showNativeMediaNotification(false, true);
            // Never two players at once: silence the widget playback service.
            try {
                getContext().stopService(new Intent(getContext(), WidgetMediaPlaybackService.class));
            } catch (Exception ignored) {
            }
            if (urls.isEmpty()) {
                clearNativeMediaNotification();
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("mode", mode);
                ret.put("generation", generation);
                ret.put("error", "no_urls");
                call.resolve(ret);
                return;
            }
            tryNativeMediaCandidate(generation, urls, 0, mode, timeoutMs, call);
        });
    }

    private void tryNativeMediaCandidate(int generation, List<String> urls, int index,
                                         String mode, int timeoutMs, PluginCall call) {
        if (generation != nativeMediaGeneration) return;
        if (index >= urls.size()) {
            if (nativeMediaPendingCall == call) nativeMediaPendingCall = null;
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("mode", mode);
            ret.put("generation", generation);
            ret.put("error", "all_candidates_failed");
            call.resolve(ret);
            return;
        }
        final String url = urls.get(index);
        final MediaPlayer player = new MediaPlayer();
        nativeMediaPlayer = player;
        nativeMediaUrl = url;
        nativeMediaPlaying = false;
        nativeMediaPrepared = false;
        nativeMediaPendingCall = call;
        try {
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build());
            player.setWakeMode(getContext(), PowerManager.PARTIAL_WAKE_LOCK);
            Map<String, String> headers = new HashMap<>();
            headers.put("User-Agent", "Refigho/2.0");
            if ("radio".equals(mode)) headers.put("Icy-MetaData", "0");
            player.setDataSource(getContext(), Uri.parse(url), headers);
        } catch (Exception error) {
            releaseNativeMediaPlayer();
            tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call);
            return;
        }
        player.setOnPreparedListener(mp -> {
            if (generation != nativeMediaGeneration || nativeMediaPlayer != mp) return;
            clearNativeMediaTimeout();
            nativeMediaPrepared = true;
            try {
                mp.start();
            } catch (Exception error) {
                releaseNativeMediaPlayer();
                tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call);
                return;
            }
            nativeMediaPlaying = true;
            showNativeMediaNotification(true, false);
            if (nativeMediaPendingCall == call) nativeMediaPendingCall = null;
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("url", url);
            ret.put("index", index);
            ret.put("mode", mode);
            ret.put("generation", generation);
            int durationMs = -1;
            try {
                durationMs = mp.getDuration();
            } catch (Exception ignored) {
            }
            ret.put("durationMs", durationMs);
            call.resolve(ret);
        });
        player.setOnErrorListener((mp, what, extra) -> {
            if (generation != nativeMediaGeneration || nativeMediaPlayer != mp) return true;
            boolean wasLoading = nativeMediaPendingCall == call;
            releaseNativeMediaPlayer();
            if (wasLoading) {
                tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call);
            } else {
                // Stream died mid-playback: let JS reconnect / advance.
                showNativeMediaNotification(false, true);
                JSObject event = new JSObject();
                event.put("mode", mode);
                event.put("url", url);
                event.put("error", true);
                notifyListeners("nativeMediaEnded", event);
            }
            return true;
        });
        player.setOnCompletionListener(mp -> {
            if (generation != nativeMediaGeneration || nativeMediaPlayer != mp) return;
            releaseNativeMediaPlayer();
            showNativeMediaNotification(false, false);
            JSObject event = new JSObject();
            event.put("mode", mode);
            event.put("url", url);
            event.put("error", false);
            notifyListeners("nativeMediaEnded", event);
        });
        Runnable timeout = () -> {
            if (generation != nativeMediaGeneration || nativeMediaPlayer != player) return;
            if (nativeMediaPendingCall != call) return;
            releaseNativeMediaPlayer();
            tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call);
        };
        nativeMediaTimeoutRunnable = timeout;
        mainHandler.postDelayed(timeout, timeoutMs);
        try {
            player.prepareAsync();
        } catch (Exception error) {
            clearNativeMediaTimeout();
            releaseNativeMediaPlayer();
            tryNativeMediaCandidate(generation, urls, index + 1, mode, timeoutMs, call);
        }
    }

    private void clearNativeMediaTimeout() {
        if (nativeMediaTimeoutRunnable != null) {
            mainHandler.removeCallbacks(nativeMediaTimeoutRunnable);
            nativeMediaTimeoutRunnable = null;
        }
    }

    private void releaseNativeMediaPlayer() {
        clearNativeMediaTimeout();
        MediaPlayer player = nativeMediaPlayer;
        nativeMediaPlayer = null;
        nativeMediaUrl = "";
        nativeMediaPlaying = false;
        nativeMediaPrepared = false;
        if (player != null) {
            try {
                player.setOnPreparedListener(null);
                player.setOnErrorListener(null);
                player.setOnCompletionListener(null);
            } catch (Exception ignored) {
            }
            try {
                player.stop();
            } catch (Exception ignored) {
            }
            try {
                player.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void supersedeNativeMediaPending(String error) {
        PluginCall pending = nativeMediaPendingCall;
        nativeMediaPendingCall = null;
        if (pending != null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", error);
            pending.resolve(ret);
        }
    }

    @PluginMethod
    public void nativeMediaPause(PluginCall call) {
        mainHandler.post(() -> {
            boolean ok = false;
            if (nativeMediaPlayer != null && nativeMediaPlaying) {
                try {
                    nativeMediaPlayer.pause();
                    nativeMediaPlaying = false;
                    ok = true;
                    showNativeMediaNotification(false, false);
                } catch (Exception ignored) {
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void nativeMediaResume(PluginCall call) {
        mainHandler.post(() -> {
            boolean ok = false;
            if (nativeMediaPlayer != null && nativeMediaPrepared && !nativeMediaPlaying) {
                requestNativeMediaAudioFocus();
                try {
                    nativeMediaPlayer.start();
                    nativeMediaPlaying = true;
                    ok = true;
                    showNativeMediaNotification(true, false);
                } catch (Exception ignored) {
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void nativeMediaStop(PluginCall call) {
        Integer generationObj = call.getInt("generation", 0);
        final int generation = generationObj != null ? generationObj : 0;
        mainHandler.post(() -> {
            JSObject ret = new JSObject();
            // A stale stop (from a superseded start) must not kill the
            // playback a newer start already owns.
            if (generation > 0 && generation != nativeMediaGeneration) {
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }
            nativeMediaGeneration++;
            supersedeNativeMediaPending("stopped");
            releaseNativeMediaPlayer();
            nativeMediaMode = "";
            abandonNativeMediaAudioFocus();
            clearNativeMediaNotification();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void nativeMediaSeek(PluginCall call) {
        Integer positionObj = call.getInt("positionMs", 0);
        final int positionMs = Math.max(0, positionObj != null ? positionObj : 0);
        mainHandler.post(() -> {
            boolean ok = false;
            if (nativeMediaPlayer != null && nativeMediaPrepared) {
                try {
                    nativeMediaPlayer.seekTo(positionMs);
                    ok = true;
                    showNativeMediaNotification(nativeMediaPlaying, false);
                } catch (Exception ignored) {
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void nativeMediaState(PluginCall call) {
        mainHandler.post(() -> {
            JSObject ret = new JSObject();
            int positionMs = 0;
            int durationMs = -1;
            if (nativeMediaPlayer != null && nativeMediaPrepared) {
                try {
                    positionMs = Math.max(0, nativeMediaPlayer.getCurrentPosition());
                } catch (Exception ignored) {
                }
                try {
                    durationMs = nativeMediaPlayer.getDuration();
                } catch (Exception ignored) {
                }
            }
            ret.put("ok", nativeMediaPlayer != null);
            ret.put("mode", nativeMediaMode);
            ret.put("playing", nativeMediaPlaying);
            ret.put("positionMs", positionMs);
            ret.put("durationMs", durationMs);
            ret.put("url", nativeMediaUrl);
            ret.put("generation", nativeMediaGeneration);
            call.resolve(ret);
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(() -> {
            nativeMediaGeneration++;
            supersedeNativeMediaPending("destroyed");
            releaseNativeMediaPlayer();
            nativeMediaMode = "";
            abandonNativeMediaAudioFocus();
            clearNativeMediaNotification();
        });
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getNativeCapabilities(PluginCall call) {
        call.resolve(buildCapsObject());
    }

    /**
     * The app must be explicitly selected by the user as the Android Assistant
     * before requesting Play-restricted SMS and Call Log permissions.
     */
    public static boolean isAssistantRoleHeld(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || context == null) return false;
        RoleManager roleManager = (RoleManager) context.getSystemService(Context.ROLE_SERVICE);
        return roleManager != null
                && roleManager.isRoleAvailable(RoleManager.ROLE_ASSISTANT)
                && roleManager.isRoleHeld(RoleManager.ROLE_ASSISTANT);
    }

    /** Opens Android's dedicated default voice-assistant settings page, with safe fallbacks. */
    @PluginMethod
    public void openAssistantSettings(PluginCall call) {
        String[] actions = new String[] {
                "android.settings.VOICE_INPUT_SETTINGS",
                "android.settings.MANAGE_DEFAULT_APPS_SETTINGS",
                Settings.ACTION_SETTINGS
        };
        for (String action : actions) {
            try {
                Intent intent = new Intent(action);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(getContext().getPackageManager()) != null) {
                    getContext().startActivity(intent);
                    JSObject result = new JSObject();
                    result.put("ok", true);
                    result.put("openedAction", action);
                    call.resolve(result);
                    return;
                }
            } catch (Exception ignored) {
                // Try the next system settings entry point.
            }
        }
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("message", "باز کردن تنظیمات دستیار این دستگاه ممکن نشد.");
        call.resolve(result);
    }

    @PluginMethod
    public void openVoiceInputSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception ignored) { call.reject("تنظیمات ورودی گفتار باز نشد"); }
        }
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        JSObject result = new JSObject();
        try {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.resolveActivity(getContext().getPackageManager()) == null) {
                result.put("ok", false);
                result.put("message", "تنظیمات بلوتوث در این دستگاه در دسترس نیست.");
            } else {
                getContext().startActivity(intent);
                result.put("ok", true);
                result.put("message", "تنظیمات بلوتوث باز شد.");
            }
        } catch (Exception error) {
            result.put("ok", false);
            result.put("message", "باز کردن تنظیمات بلوتوث ممکن نشد.");
        }
        call.resolve(result);
    }

    @PluginMethod
    public void requestAssistantRole(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            result.put("available", false);
            result.put("held", false);
            result.put("message", "نقش دستیار پیش‌فرض به اندروید ۱۰ یا بالاتر نیاز دارد.");
            call.resolve(result);
            return;
        }
        RoleManager roleManager = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
        if (roleManager == null || !roleManager.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
            result.put("available", false);
            result.put("held", false);
            result.put("message", "نقش دستیار در این نسخه اندروید یا دستگاه در دسترس نیست.");
            call.resolve(result);
            return;
        }
        if (roleManager.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
            result.put("available", true);
            result.put("held", true);
            result.put("message", "رفیقو دستیار پیش‌فرض دستگاه است.");
            call.resolve(result);
            return;
        }
        try {
            Intent requestIntent = roleManager.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT);
            startActivityForResult(call, requestIntent, "handleAssistantRoleResult");
        } catch (Exception error) {
            result.put("available", true);
            result.put("held", isAssistantRoleHeld(getContext()));
            result.put("requestLaunched", false);
            result.put("errorType", error.getClass().getSimpleName());
            result.put("message", "اندروید نتوانست پنجره انتخاب دستیار پیش‌فرض را باز کند. لطفاً از تنظیمات برنامه‌های پیش‌فرض گوشی اقدام کنید.");
            call.resolve(result);
        }
    }

    @ActivityCallback
    private void handleAssistantRoleResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;
        boolean held = isAssistantRoleHeld(getContext());
        int resultCode = activityResult != null ? activityResult.getResultCode() : Integer.MIN_VALUE;
        JSObject result = new JSObject();
        result.put("available", true);
        result.put("held", held);
        result.put("requestLaunched", true);
        result.put("activityResultCode", resultCode);
        result.put("accepted", held && resultCode == Activity.RESULT_OK);
        result.put("message", held
                ? "رفیقو به‌عنوان دستیار پیش‌فرض انتخاب شد."
                : resultCode == Activity.RESULT_CANCELED
                    ? "پنجره انتخاب دستیار باز شد، اما انتخاب تأیید نشد. برای فعال‌شدن امکانات وابسته، رفیقو باید دستیار پیش‌فرض شود."
                    : "درخواست انتخاب دستیار برگشت، اما اندروید انتخاب رفیقو را تأیید نکرد. کد نتیجه: " + resultCode);
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermissionsAndMiuiSetup(PluginCall call) {
        Context ctx = getContext();
        List<String> needed = collectMissingRuntimePermissions(ctx);

        if (!needed.isEmpty() && getActivity() != null) {
            // Request Android runtime permissions first WITHOUT launching Settings on top,
            // otherwise Android auto-dismisses the permission dialog behind Settings!
            ActivityCompat.requestPermissions(getActivity(), needed.toArray(new String[0]), PERM_REQ_CODE);
            call.resolve(buildCapsObject());
            return;
        }

        // All runtime permissions are already granted -> guide battery optimization / overlay / autostart
        openNextBackgroundSetting(ctx);
        call.resolve(buildCapsObject());
    }

    @PluginMethod
    public void requestSmsPermissionsOnly(PluginCall call) {
        Context ctx = getContext();
        if (!isAssistantRoleHeld(ctx)) {
            // Do not prompt for restricted permissions before Assistant role consent.
            call.resolve(buildCapsObject());
            return;
        }
        List<String> smsPerms = new ArrayList<>();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {            smsPerms.add(Manifest.permission.READ_CALL_LOG);
        }
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) {
            smsPerms.add(Manifest.permission.RECEIVE_SMS);
        }
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            smsPerms.add(Manifest.permission.SEND_SMS);
        }
        if (!smsPerms.isEmpty() && getActivity() != null) {
            ActivityCompat.requestPermissions(getActivity(), smsPerms.toArray(new String[0]), PERM_REQ_CODE + 1);
        }
        call.resolve(buildCapsObject());
    }

    @PluginMethod
    public void openBatteryAndAutostartSettings(PluginCall call) {
        openNextBackgroundSetting(getContext());
        call.resolve(buildCapsObject());
    }

    private List<String> collectMissingRuntimePermissions(Context ctx) {
        List<String> needed = new ArrayList<>();
        // SMS and Call Log permissions are Play-restricted.
        // Request them only while the user has actively selected Refigho as Assistant.
        boolean assistantRoleHeld = isAssistantRoleHeld(ctx);
        List<String> basePerms = new ArrayList<>();
        basePerms.add(Manifest.permission.READ_PHONE_STATE);
        basePerms.add(Manifest.permission.READ_CONTACTS);
        basePerms.add(Manifest.permission.CALL_PHONE);
        basePerms.add(Manifest.permission.RECORD_AUDIO);
        if (assistantRoleHeld) {
            basePerms.add(Manifest.permission.RECEIVE_SMS);
            basePerms.add(Manifest.permission.SEND_SMS);
            basePerms.add(Manifest.permission.READ_CALL_LOG);
        }
        for (String perm : basePerms) {
            if (ContextCompat.checkSelfPermission(ctx, perm) != PackageManager.PERMISSION_GRANTED) {
                needed.add(perm);
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.ANSWER_PHONE_CALLS);
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        return needed;
    }

    private void openNextBackgroundSetting(Context ctx) {
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                Intent batteryIntent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                batteryIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                batteryIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(batteryIntent);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
                Intent overlayIntent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + ctx.getPackageName())
                );
                overlayIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(overlayIntent);
            } else {
                openMiuiAutostartIfAvailable(ctx);
            }
        } catch (Exception ignored) {
            openMiuiAutostartIfAvailable(ctx);
        }
    }

    @PluginMethod
    public void setDeviceIdentity(PluginCall call) {
        String deviceOwner = call.getString("deviceOwner", "man");
        String selfName = call.getString("selfName", "من");
        String partnerName = call.getString("partnerName", "همراه");
        String assistantName = call.getString("assistantName", "رفیقو");

        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putString("device_owner", "zari".equals(deviceOwner) ? "zari" : "man")
                .putString("self_name", selfName)
                .putString("partner_name", partnerName)
                .putString("assistant_name", assistantName)
                .apply();

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void listenOncePersian(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            if (getActivity() != null) {
                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.RECORD_AUDIO}, PERM_REQ_CODE + 2);
            }
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("error", "دسترسی میکروفون لازم است؛ لطفاً اجازه میکروفون را تایید کنید و دوباره بزنید.");
            call.resolve(ret);
            return;
        }

        final AtomicBoolean settled = new AtomicBoolean(false);
        final Runnable listenTimeout = () -> {
            if (!settled.compareAndSet(false, true)) return;
            destroyActiveRecognizer();
            JSObject timeoutResult = new JSObject();
            timeoutResult.put("ok", false);
            timeoutResult.put("error", "زمان گوش دادن تمام شد.");
            call.resolve(timeoutResult);
        };
        mainHandler.post(() -> {
            destroyActiveRecognizer();

            boolean hasNetwork = CallAnnouncerService.isNetworkConnected(ctx);
            boolean hasOfflineVosk = WakeWordForegroundService.isOfflineModelReady(ctx);
            boolean speechRecAvailable = SpeechRecognizer.isRecognitionAvailable(ctx);

            // Online: Google Persian recognition first (more accurate for
            // search commands), Vosk as fallback on network/server errors.
            // Offline: streaming Vosk.
            if (hasOfflineVosk && !hasNetwork) {
                startVoskOnceRecognition(ctx, call, settled, 0);
                return;
            }

            if (!speechRecAvailable) {
                startVoskOnceRecognition(ctx, call, settled, -1);
                return;
            }

            try {
                SpeechRecognizer recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
                activeRecognizer = recognizer;

                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {
                        JSObject level = new JSObject();
                        level.put("rms", rmsdB);
                        notifyListeners("speechLevel", level);
                    }
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onPartialResults(Bundle partialResults) {}
                    @Override public void onEvent(int eventType, Bundle params) {}

                    @Override
                    public void onError(int error) {
                        destroyRecognizerIfCurrent(recognizer);
                        boolean shouldTryVoskFallback =
                                error == SpeechRecognizer.ERROR_NETWORK
                                        || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
                                        || error == SpeechRecognizer.ERROR_SERVER
                                        || error == SpeechRecognizer.ERROR_CLIENT;
                        if (shouldTryVoskFallback && !settled.get()) {
                            mainHandler.removeCallbacks(listenTimeout);
                            startVoskOnceRecognition(ctx, call, settled, error);
                            return;
                        }
                        mainHandler.removeCallbacks(listenTimeout);
                        if (!settled.compareAndSet(false, true)) return;
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("errorCode", error);
                        ret.put("error", mapSpeechError(error));
                        call.resolve(ret);
                    }

                    @Override
                    public void onResults(Bundle results) {
                        mainHandler.removeCallbacks(listenTimeout);
                        if (!settled.compareAndSet(false, true)) return;
                        destroyRecognizerIfCurrent(recognizer);
                        ArrayList<String> matches = results != null
                                ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                : null;
                        ArrayList<String> transcripts = new ArrayList<>();
                        if (matches != null) {
                            for (String match : matches) {
                                if (match != null && !match.trim().isEmpty() && !transcripts.contains(match.trim())) {
                                    transcripts.add(match.trim());
                                }
                            }
                        }
                        String transcript = !transcripts.isEmpty() ? transcripts.get(0) : "";
                        JSObject ret = new JSObject();
                        ret.put("ok", !transcript.isEmpty());
                        ret.put("transcript", transcript);
                        ret.put("transcripts", new JSONArray(transcripts));
                        if (transcript.isEmpty()) {
                            ret.put("error", "صدایی شنیده نشد.");
                        }
                        call.resolve(ret);
                    }
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 5000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 5000L);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.getPackageName());
                mainHandler.postDelayed(listenTimeout, 15000L);
                recognizer.startListening(intent);
            } catch (Exception e) {
                mainHandler.removeCallbacks(listenTimeout);
                destroyActiveRecognizer();
                if (!settled.get()) {
                    startVoskOnceRecognition(ctx, call, settled, -1);
                }
            }
        });
    }

    private void startVoskOnceRecognition(
            Context ctx,
            PluginCall call,
            AtomicBoolean settled,
            int priorSpeechErrorCode
    ) {
        voskCancelRequested = false;
        new Thread(() -> {
            Model voskModel = null;
            Recognizer voskRec = null;
            SpeechService voskService = null;
            try {
                File modelRoot = WakeWordForegroundService.ensureBundledOrExistingModel(ctx);
                if (voskCancelRequested || settled.get()) {
                    // Resolve instead of returning silently: an unresolved
                    // promise left the assistant stuck in "listening" forever
                    // and it never answered again.
                    if (settled.compareAndSet(false, true)) {
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("errorCode", 6);
                        ret.put("error", "گوش دادن لغو شد.");
                        mainHandler.post(() -> call.resolve(ret));
                    }
                    return;
                }
                voskModel = new Model(modelRoot.getAbsolutePath());
                if (voskCancelRequested || settled.get()) {
                    voskModel.close();
                    if (settled.compareAndSet(false, true)) {
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("errorCode", 6);
                        ret.put("error", "گوش دادن لغو شد.");
                        mainHandler.post(() -> call.resolve(ret));
                    }
                    return;
                }
                voskRec = new Recognizer(voskModel, 16000.0f);
                voskService = new SpeechService(voskRec, 16000.0f);

                final Model boundModel = voskModel;
                final Recognizer boundRec = voskRec;
                final SpeechService boundService = voskService;
                final String[] lastPartial = new String[]{""};
                final StringBuilder completedTranscript = new StringBuilder();

                Runnable cleanupTimeout = () -> {
                    if (settled.compareAndSet(false, true)) {
                        clearVoskReferencesIfCurrent(boundService, boundRec, boundModel);
                        asyncCleanupVosk(boundService, boundRec, boundModel);
                        String text = composeRecognizedTranscript(completedTranscript.toString(), lastPartial[0]);
                        JSObject ret = new JSObject();
                        ret.put("ok", !text.isEmpty());
                        ret.put("offlineEngine", "vosk");
                        ret.put("transcript", text);
                        ArrayList<String> list = new ArrayList<>();
                        if (!text.isEmpty()) list.add(text);
                        ret.put("transcripts", new JSONArray(list));
                        if (text.isEmpty()) {
                            ret.put("error", "صدایی با تشخیص گفتار آفلاین دریافت نشد.");
                        }
                        mainHandler.post(() -> call.resolve(ret));
                    }
                };

                activeVoskModel = boundModel;
                activeVoskRecognizer = boundRec;
                activeVoskService = boundService;
                pendingVoskTimeout = cleanupTimeout;

                boolean started = boundService.startListening(new org.vosk.android.RecognitionListener() {
                    @Override public void onPartialResult(String hypothesis) {
                        String p = extractVoskField(hypothesis, "partial");
                        if (!p.isEmpty()) {
                            lastPartial[0] = p;
                            // Keep listening while speech continues; each new partial result
                            // restarts the five-second silence window.
                            mainHandler.removeCallbacks(cleanupTimeout);
                            mainHandler.postDelayed(cleanupTimeout, 5000L);
                        }
                    }

                    @Override public void onResult(String hypothesis) {
                        String text = extractVoskField(hypothesis, "text");
                        if (text.isEmpty()) return;
                        appendRecognizedSegment(completedTranscript, text);
                        lastPartial[0] = "";
                        mainHandler.removeCallbacks(cleanupTimeout);
                        mainHandler.postDelayed(cleanupTimeout, 5000L);
                    }

                    @Override public void onFinalResult(String hypothesis) {
                        String text = extractVoskField(hypothesis, "text");
                        if (!text.isEmpty()) appendRecognizedSegment(completedTranscript, text);
                        String combined = composeRecognizedTranscript(completedTranscript.toString(), lastPartial[0]);
                        if (!combined.isEmpty()) {
                            finishWithTranscript(combined);
                        } else if (settled.compareAndSet(false, true)) {
                            mainHandler.removeCallbacks(cleanupTimeout);
                            clearVoskReferencesIfCurrent(boundService, boundRec, boundModel);
                            asyncCleanupVosk(boundService, boundRec, boundModel);
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("offlineEngine", "vosk");
                            ret.put("error", "صدایی شنیده نشد.");
                            mainHandler.post(() -> call.resolve(ret));
                        }
                    }

                    @Override public void onError(Exception e) {
                        if (settled.compareAndSet(false, true)) {
                            mainHandler.removeCallbacks(cleanupTimeout);
                            clearVoskReferencesIfCurrent(boundService, boundRec, boundModel);
                            asyncCleanupVosk(boundService, boundRec, boundModel);
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("offlineEngine", "vosk");
                            ret.put("error", "خطای میکروفون در تشخیص گفتار آفلاین فارسی.");
                            mainHandler.post(() -> call.resolve(ret));
                        }
                    }

                    @Override public void onTimeout() {
                        cleanupTimeout.run();
                    }

                    private void finishWithTranscript(String transcript) {
                        if (!settled.compareAndSet(false, true)) return;
                        mainHandler.removeCallbacks(cleanupTimeout);
                        clearVoskReferencesIfCurrent(boundService, boundRec, boundModel);
                        asyncCleanupVosk(boundService, boundRec, boundModel);
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        ret.put("offlineEngine", "vosk");
                        ret.put("transcript", transcript);
                        ArrayList<String> list = new ArrayList<>();
                        list.add(transcript);
                        ret.put("transcripts", new JSONArray(list));
                        mainHandler.post(() -> call.resolve(ret));
                    }
                });

                if (!started) {
                    throw new IllegalStateException("میکروفون در دسترس نیست.");
                }
                // If nothing is spoken, return after five seconds; each recognized speech
                // segment renews this same inactivity window.
                mainHandler.postDelayed(cleanupTimeout, 5000L);
            } catch (Exception e) {
                clearVoskReferencesIfCurrent(voskService, voskRec, voskModel);
                asyncCleanupVosk(voskService, voskRec, voskModel);
                if (settled.compareAndSet(false, true)) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    if (priorSpeechErrorCode > 0) ret.put("errorCode", priorSpeechErrorCode);
                    String msg = priorSpeechErrorCode > 0
                            ? mapSpeechError(priorSpeechErrorCode) + "؛ و مدل آفلاین فارسی نیز آماده نبود."
                            : (e.getMessage() != null && !e.getMessage().isEmpty()
                                    ? e.getMessage()
                                    : "سرویس تشخیص گفتار گوگل و مدل آفلاین هیچ‌کدام آماده نیستند.");
                    ret.put("error", msg);
                    mainHandler.post(() -> call.resolve(ret));
                }
            }
        }, "RefighoVoskListenOnce").start();
    }

    private void appendRecognizedSegment(StringBuilder target, String segment) {
        if (target == null || segment == null) return;
        String incoming = segment.trim();
        if (incoming.isEmpty()) return;
        String existing = target.toString().trim();
        if (existing.isEmpty()) {
            target.append(incoming);
        } else if (existing.equals(incoming) || existing.endsWith(incoming)) {
            return;
        } else if (incoming.startsWith(existing)) {
            target.setLength(0);
            target.append(incoming);
        } else {
            target.append(" ").append(incoming);
        }
    }

    private String composeRecognizedTranscript(String completed, String partial) {
        StringBuilder combined = new StringBuilder(completed == null ? "" : completed.trim());
        appendRecognizedSegment(combined, partial);
        return combined.toString().trim();
    }

    private String extractVoskField(String json, String key) {
        try {
            return new JSONObject(json == null ? "{}" : json).optString(key, "").trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private void clearVoskReferencesIfCurrent(SpeechService svc, Recognizer rec, Model mdl) {
        if (pendingVoskTimeout != null) {
            mainHandler.removeCallbacks(pendingVoskTimeout);
            pendingVoskTimeout = null;
        }
        if (activeVoskService == svc) activeVoskService = null;
        if (activeVoskRecognizer == rec) activeVoskRecognizer = null;
        if (activeVoskModel == mdl) activeVoskModel = null;
    }

    private void asyncCleanupVosk(SpeechService svc, Recognizer rec, Model mdl) {
        if (svc == null && rec == null && mdl == null) return;
        new Thread(() -> {
            try {
                if (svc != null) {
                    svc.stop();
                    svc.shutdown();
                }
            } catch (Exception ignored) {}
            try {
                if (rec != null) rec.close();
            } catch (Exception ignored) {}
            try {
                if (mdl != null) mdl.close();
            } catch (Exception ignored) {}
        }, "RefighoVoskCleanup").start();    }

    /**
     * Web layer reports a live voice conversation (listening/processing/
     * speaking) so incoming SMS/notification speech is deferred until the
     * conversation ends instead of talking over it.
     */
    @PluginMethod
    public void setAssistantConversationActive(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        CallAnnouncerService.setAssistantConversationActive(getContext(), active);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        voskCancelRequested = true;
        mainHandler.post(this::destroyActiveRecognizer);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private void destroyRecognizerIfCurrent(SpeechRecognizer recognizer) {
        if (recognizer == null) return;
        if (activeRecognizer == recognizer) activeRecognizer = null;
        try { recognizer.cancel(); } catch (Exception ignored) {}
        try { recognizer.destroy(); } catch (Exception ignored) {}
    }

    private void destroyActiveRecognizer() {
        voskCancelRequested = true;
        SpeechRecognizer recognizer = activeRecognizer;
        activeRecognizer = null;
        if (recognizer != null) {
            try { recognizer.cancel(); } catch (Exception ignored) {}
            try { recognizer.destroy(); } catch (Exception ignored) {}
        }
        SpeechService voskSvc = activeVoskService;
        Recognizer voskRec = activeVoskRecognizer;
        Model voskMdl = activeVoskModel;
        clearVoskReferencesIfCurrent(voskSvc, voskRec, voskMdl);
        asyncCleanupVosk(voskSvc, voskRec, voskMdl);
    }

    private String mapSpeechError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO: return "خطای دریافت صدا از میکروفون";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "اجازه میکروفون داده نشده است";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "سرویس گفتار گوگل به اینترنت دسترسی ندارد";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "صدایی تشخیص داده نشد";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "میکروفون در حال استفاده است";
            default: return "خطای موقت تشخیص گفتار (" + error + ")";
        }
    }

    private String normalizeDialNumber(String raw) {
        if (raw == null) return "";
        String persianDigits = "۰۱۲۳۴۵۶۷۸۹";
        String arabicDigits = "٠١٢٣٤٥٦٧٨٩";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            int pIdx = persianDigits.indexOf(ch);
            if (pIdx >= 0) {
                sb.append((char) ('0' + pIdx));
                continue;
            }
            int aIdx = arabicDigits.indexOf(ch);
            if (aIdx >= 0) {
                sb.append((char) ('0' + aIdx));
                continue;
            }
            if ((ch >= '0' && ch <= '9') || ch == '+' || ch == '*' || ch == '#') {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    @PluginMethod
    public void executeDeviceAction(PluginCall call) {
        Context ctx = getContext();
        String action = call.getString("action", "");
        String rawPhone = call.getString("phone", "");
        String smsBody = call.getString("smsBody", "");
        String name = call.getString("name", "");
        String urlArg = call.getString("url", "");
        String queryArg = call.getString("query", "");
        String modeArg = call.getString("mode", "");
        String opsArg = call.getString("ops", "");
        String captionArg = call.getString("caption", "");
        String photoPathArg = call.getString("photoPath", "");
        Integer hourArg = call.getInt("hour");
        Integer minuteArg = call.getInt("minute");
        Integer secondsArg = call.getInt("seconds");
        String phone = normalizeDialNumber(rawPhone);

        JSObject ret = new JSObject();
        try {
            switch (action) {
                case "make_call": {
                    if (!call.getBoolean("confirmed", false)) {
                        ret.put("ok", false);
                        ret.put("message", "برقراری تماس بدون تأیید صریح کاربر مسدود شد.");
                        call.resolve(ret);
                        return;
                    }
                    if (phone.isEmpty()) {
                        ret.put("ok", false);
                        ret.put("message", "شماره تلفنی برای " + (name.isEmpty() ? "این مخاطب" : name) + " ثبت نشده است.");
                        call.resolve(ret);
                        return;
                    }
                    boolean hasCallPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED;
                    if (!hasCallPerm && getActivity() != null) {
                        ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.CALL_PHONE}, PERM_REQ_CODE + 3);
                    }
                    Intent callIntent = new Intent(hasCallPerm ? Intent.ACTION_CALL : Intent.ACTION_DIAL, Uri.parse("tel:" + phone));
                    callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(callIntent);
                    ret.put("ok", true);
                    if (hasCallPerm) {
                        ret.put("message", "در حال برقراری تماس با " + (name.isEmpty() ? phone : name));
                    } else {
                        ret.put("message", "شماره‌گیر برای " + (name.isEmpty() ? phone : name) + " باز شد (برای تماس مستقیم بدون لمس، اجازه تلفن را تایید کنید).");
                    }
                    call.resolve(ret);
                    return;
                }
                case "end_call": {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        boolean hasAnswerPerm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED;
                        if (!hasAnswerPerm) {
                            if (getActivity() != null) {
                                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.ANSWER_PHONE_CALLS}, PERM_REQ_CODE + 4);
                            }
                            ret.put("ok", false);
                            ret.put("message", "برای قطع کردن تماس با دستور صوتی، لطفاً اجازه مدیریت تماس‌ها را تایید کنید.");
                            call.resolve(ret);
                            return;
                        }
                        TelecomManager tm = (TelecomManager) ctx.getSystemService(Context.TELECOM_SERVICE);
                        boolean ended = tm != null && tm.endCall();
                        ret.put("ok", ended);
                        ret.put("message", ended ? "تماس قطع شد." : "در حال حاضر تماس فعالی برای قطع کردن وجود نداشت.");
                        call.resolve(ret);
                        return;
                    }
                    ret.put("ok", false);
                    ret.put("message", "قطع تماس خودکار از اندروید ۹ به بالا پشتیبانی می‌شود.");
                    call.resolve(ret);
                    return;
                }
                case "send_sms": {
                    // Defense in depth: SMS must never be sent by an unconfirmed
                    // command path, even if a UI/parser regression occurs.
                    if (!call.getBoolean("confirmed", false)) {
                        ret.put("ok", false);
                        ret.put("message", "ارسال پیامک بدون تأیید صریح کاربر مسدود شد.");
                        call.resolve(ret);
                        return;
                    }
                    if (phone.isEmpty()) {
                        ret.put("ok", false);
                        ret.put("message", "شماره‌ای برای ارسال پیامک به " + (name.isEmpty() ? "این شخص" : name) + " پیدا نشد.");
                        call.resolve(ret);
                        return;
                    }
                    if (smsBody == null || smsBody.trim().isEmpty()) {
                        ret.put("ok", false);
                        ret.put("message", "متن پیامک خالی است.");
                        call.resolve(ret);
                        return;
                    }
                    boolean hasSmsPerm = isAssistantRoleHeld(ctx)
                            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED;
                    if (hasSmsPerm) {
                        SmsManager smsManager = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                                ? ctx.getSystemService(SmsManager.class)
                                : SmsManager.getDefault();
                        if (smsManager == null) smsManager = SmsManager.getDefault();
                        ArrayList<String> parts = smsManager.divideMessage(smsBody.trim());
                        smsManager.sendMultipartTextMessage(phone, null, parts, null, null);
                        ret.put("ok", true);
                        ret.put("message", "پیامک به " + (name.isEmpty() ? phone : name) + " ارسال شد.");
                        call.resolve(ret);
                        return;
                    }
                    // Without Assistant role (or without the direct-send permission), hand off
                    // to the user's SMS app. Do not prompt for SEND_SMS from this fallback path.
                    Intent smsIntent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + phone));
                    smsIntent.putExtra("sms_body", smsBody.trim());
                    smsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(smsIntent);
                    ret.put("ok", true);
                    ret.put("message", "صفحه ارسال پیامک آماده شد (برای ارسال کاملاً خودکار، اجازه ارسال SMS را تایید کنید).");
                    call.resolve(ret);
                    return;
                }
                case "volume_up":
                case "volume_down":
                case "volume_max":
                case "volume_min":
                case "volume_mute": {
                    AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        ret.put("ok", false);
                        ret.put("message", "مدیریت صدا در دسترس نیست.");
                        call.resolve(ret);
                        return;
                    }
                    if ("volume_up".equals(action)) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                        am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_RAISE, 0);
                        ret.put("message", "صدای گوشی زیاد شد.");
                    } else if ("volume_down".equals(action)) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                        am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_LOWER, 0);
                        ret.put("message", "صدای گوشی کم شد.");
                    } else if ("volume_min".equals(action)) {
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, AudioManager.FLAG_SHOW_UI);
                        try {
                            am.setStreamVolume(AudioManager.STREAM_RING, 0, 0);
                        } catch (Exception ignored) {}
                        ret.put("message", "صدای رسانه و زنگ گوشی تا حداقل پایین آورده شد.");
                    } else if ("volume_max".equals(action)) {
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC), AudioManager.FLAG_SHOW_UI);
                        try {
                            am.setStreamVolume(AudioManager.STREAM_RING, am.getStreamMaxVolume(AudioManager.STREAM_RING), 0);
                        } catch (Exception ignored) {}
                        ret.put("message", "صدای گوشی روی حداکثر تنظیم شد.");
                    } else {
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, AudioManager.FLAG_SHOW_UI);
                        ret.put("message", "صدای رسانه قطع شد.");
                    }
                    ret.put("ok", true);
                    call.resolve(ret);
                    return;
                }
                case "ringer_silent":
                case "ringer_vibrate":
                case "ringer_normal": {
                    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                    AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) {
                        ret.put("ok", false);
                        ret.put("message", "مدیریت حالت زنگ در دسترس نیست.");
                        call.resolve(ret);
                        return;
                    }
                    boolean needsDndPolicy = "ringer_silent".equals(action) || "ringer_normal".equals(action);
                    if (needsDndPolicy && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && nm != null && !nm.isNotificationPolicyAccessGranted()) {
                        Intent policyIntent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                        policyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(policyIntent);
                        ret.put("ok", false);
                        ret.put("needsPolicyAccess", true);
                        ret.put("message", "برای تغییر حالت سایلنت و زنگ، لطفاً در صفحه بازشده اجازه «مزاحم نشوید / Do Not Disturb» را برای رفیقو روشن کنید.");
                        call.resolve(ret);
                        return;
                    }
                    int mode = "ringer_silent".equals(action)
                            ? AudioManager.RINGER_MODE_SILENT
                            : "ringer_vibrate".equals(action)
                            ? AudioManager.RINGER_MODE_VIBRATE
                            : AudioManager.RINGER_MODE_NORMAL;
                    try {
                        am.setRingerMode(mode);
                        ret.put("ok", true);
                        ret.put("message", mode == AudioManager.RINGER_MODE_SILENT
                                ? "گوشی روی حالت سایلنت (بی‌صدا) قرار گرفت."
                                : mode == AudioManager.RINGER_MODE_VIBRATE
                                ? "گوشی روی حالت ویبره (لرزش) قرار گرفت."
                                : "صدای زنگ گوشی فعال و روی حالت عادی قرار گرفت.");
                    } catch (SecurityException se) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            Intent policyIntent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                            policyIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            ctx.startActivity(policyIntent);
                        }
                        ret.put("ok", false);
                        ret.put("needsPolicyAccess", true);
                        ret.put("message", "لطفاً دسترسی حالت مزاحم نشوید را برای تغییر وضعیت زنگ فعال کنید.");
                    }
                    call.resolve(ret);
                    return;
                }
                case "take_photo": {
                    Intent camIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    if (camIntent.resolveActivity(ctx.getPackageManager()) == null) {
                        ret.put("ok", false);
                        ret.put("message", "برنامه دوربین سازگار روی گوشی پیدا نشد.");
                        call.resolve(ret);
                        return;
                    }
                    File photoDir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Refigho");
                    if (!photoDir.exists() && !photoDir.mkdirs()) throw new Exception("ساخت پوشه عکس ممکن نشد.");
                    File photoFile = new File(photoDir, "Refigho_" + System.currentTimeMillis() + ".jpg");
                    Uri photoUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", photoFile);
                    camIntent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
                    camIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    camIntent.setClipData(android.content.ClipData.newRawUri("Refigho photo", photoUri));
                    startActivityForResult(call, camIntent, "handleCameraCaptureResult");
                    return;
                }
                case "share_photo": {
                    File shareFile = lastRefighoPhoto(ctx, photoPathArg);
                    if (shareFile == null) {
                        ret.put("ok", false);
                        ret.put("message", "عکسی از رفیقو پیدا نکردم که ببرمش؛ اول بگو «عکس بگیر» تا دوربین رو باز کنم.");
                        call.resolve(ret);
                        return;
                    }
                    String shareMsg = sharePhotoToApp(ctx, shareFile, queryArg, name, modeArg, captionArg);
                    ret.put("ok", shareMsg != null);
                    ret.put("message", shareMsg != null ? shareMsg
                            : "برنامه مقصد روی گوشی پیدا نشد یا اشتراک‌گذاری عکس رو قبول نکرد.");
                    call.resolve(ret);
                    return;
                }
                case "edit_photo": {
                    File editFile = lastRefighoPhoto(ctx, photoPathArg);
                    if (editFile == null) {
                        ret.put("ok", false);
                        ret.put("message", "عکسی از رفیقو پیدا نکردم که ادیتش کنم؛ اول بگو «عکس بگیر».");
                        call.resolve(ret);
                        return;
                    }
                    // Bitmap work off the UI thread; resolve when saved.
                    new Thread(() -> {
                        JSObject out = new JSObject();
                        try {
                            File edited = applyPhotoEdits(ctx, editFile, opsArg);
                            out.put("ok", edited != null);
                            if (edited != null) {
                                out.put("savedPath", edited.getAbsolutePath());
                                out.put("message", "ادیت عکس انجام شد.");
                            } else {
                                out.put("message", "ادیت عکس انجام نشد؛ فایل عکس خوانا نبود.");
                            }
                        } catch (Throwable t) {
                            out.put("ok", false);
                            out.put("message", "ادیت عکس انجام نشد.");
                        }
                        mainHandler.post(() -> call.resolve(out));
                    }, "RefighoPhotoEdit").start();
                    return;
                }
                case "record_video": {
                    Intent vidIntent = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
                    vidIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(vidIntent);
                    ret.put("ok", true);
                    ret.put("message", "دوربین فیلم‌برداری آماده شد.");
                    call.resolve(ret);
                    return;
                }
                case "record_audio_start": {
                    if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        if (getActivity() != null) {
                            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.RECORD_AUDIO}, PERM_REQ_CODE + 6);
                        }
                        ret.put("ok", false);
                        ret.put("permissionRequired", true);
                        ret.put("message", "برای ضبط صدا لطفاً اجازه میکروفون را تایید کنید.");
                        call.resolve(ret);
                        return;
                    }
                    stopRecorderQuietly(false);
                    File recDir = new File(ctx.getCacheDir(), "recordings");
                    if (!recDir.exists()) recDir.mkdirs();
                    activeRecorderTempFile = new File(recDir, "voice_" + System.currentTimeMillis() + ".m4a");
                    MediaRecorder mr = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                            ? new MediaRecorder(ctx)
                            : new MediaRecorder();
                    mr.setAudioSource(MediaRecorder.AudioSource.MIC);
                    mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                    mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                    mr.setAudioEncodingBitRate(128000);
                    mr.setAudioSamplingRate(44100);
                    mr.setOutputFile(activeRecorderTempFile.getAbsolutePath());
                    mr.prepare();
                    mr.start();
                    activeRecorder = mr;
                    ret.put("ok", true);
                    ret.put("recording", true);
                    ret.put("message", "ضبط صدا شروع شد. هر زمان خواستید بگویید «ضبط را متوقف کن».");
                    call.resolve(ret);
                    return;
                }
                case "record_audio_stop": {
                    if (activeRecorder == null) {
                        ret.put("ok", false);
                        ret.put("message", "در حال حاضر ضبط صدایی فعال نیست.");
                        call.resolve(ret);
                        return;
                    }
                    String savedPath = stopRecorderQuietly(true);
                    ret.put("ok", savedPath != null);
                    ret.put("recording", false);
                    ret.put("savedPath", savedPath != null ? savedPath : "");
                    ret.put("message", savedPath != null
                            ? "ضبط صدا متوقف شد و در حافظه ذخیره گردید: " + savedPath
                            : "ضبط صدا متوقف شد.");
                    call.resolve(ret);
                    return;
                }
                case "flashlight_on":
                case "flashlight_off": {
                    boolean turnOn = "flashlight_on".equals(action);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
                        if (cm != null) {
                            String chosenId = null;
                            for (String camId : cm.getCameraIdList()) {
                                CameraCharacteristics chars = cm.getCameraCharacteristics(camId);
                                Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                                if (Boolean.TRUE.equals(hasFlash)) {
                                    Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                                    if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                                        chosenId = camId;
                                        break;
                                    } else if (chosenId == null) {
                                        chosenId = camId;
                                    }
                                }
                            }
                            if (chosenId != null) {
                                cm.setTorchMode(chosenId, turnOn);
                                ret.put("ok", true);
                                ret.put("message", turnOn ? "چراغ قوه گوشی روشن شد." : "چراغ قوه گوشی خاموش شد.");
                                call.resolve(ret);
                                return;
                            }
                        }
                    }
                    ret.put("ok", false);
                    ret.put("message", "دسترسی به فلاش/چراغ قوه روی این دستگاه در دسترس نبود.");
                    call.resolve(ret);
                    return;
                }
                case "open_app": {
                    String appQuery = !name.trim().isEmpty() ? name.trim() : queryArg.trim();
                    boolean launched = launchInstalledAppByQuery(ctx, appQuery);
                    ret.put("ok", launched);
                    ret.put("message", launched
                            ? "برنامه «" + appQuery + "» باز شد."
                            : "برنامه «" + appQuery + "» روی گوشی پیدا نشد یا نصب نیست.");
                    call.resolve(ret);
                    return;
                }
                case "close_app": {
                    Activity activity = getActivity();
                    boolean movedToBackground = activity != null && activity.moveTaskToBack(true);
                    ret.put("ok", movedToBackground);
                    ret.put("message", movedToBackground                            ? "رفیقو به پس‌زمینه رفت."
                            : "خروج از برنامه در این دستگاه در دسترس نیست.");
                    call.resolve(ret);
                    return;
                }
                case "download_url": {
                    String targetUrl = urlArg.trim();
                    if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
                        ret.put("ok", false);
                        ret.put("message", "آدرس معتبری برای دانلود ارسال نشد.");
                        call.resolve(ret);
                        return;
                    }
                    DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm == null) {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
                        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(viewIntent);
                        ret.put("ok", true);
                        ret.put("message", "لینک در مرورگر باز شد.");
                        call.resolve(ret);
                        return;
                    }
                    String guessedName = URLUtil.guessFileName(targetUrl, null, null);
                    String cleanTitle = !name.trim().isEmpty() ? name.trim().replaceAll("[^A-Za-z0-9\\u0600-\\u06FF._-]", "_") : guessedName;
                    String safeFileName = (guessedName != null && !guessedName.isEmpty() && !guessedName.equals("downloadfile.bin"))
                            ? guessedName.replaceAll("[^A-Za-z0-9._-]", "_")
                            : (cleanTitle.contains(".") ? cleanTitle : "download_" + System.currentTimeMillis() + ".bin");
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(targetUrl));
                    req.setTitle(!name.trim().isEmpty() ? name.trim() : safeFileName);
                    req.setDescription("دانلود با دستیار رفیقو");
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Refigho/" + safeFileName);
                    dm.enqueue(req);
                    ret.put("ok", true);
                    ret.put("message", "دانلود در نوار اعلان گوشی شروع شد و در پوشه Download/Refigho ذخیره می‌شود.");
                    call.resolve(ret);
                    return;
                }
                case "open_url": {
                    String targetUrl = urlArg.trim();
                    if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
                        String q = !queryArg.trim().isEmpty() ? queryArg.trim() : targetUrl;
                        targetUrl = "https://www.google.com/search?q=" + Uri.encode(q);
                    }
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
                    viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(viewIntent);
                    ret.put("ok", true);
                    ret.put("message", "صفحه وب در مرورگر گوشی باز شد.");
                    call.resolve(ret);
                    return;
                }
                case "open_navigation": {
                    String dest = !queryArg.trim().isEmpty() ? queryArg.trim() : name.trim();
                    Uri geoUri = Uri.parse("geo:0,0?q=" + Uri.encode(dest));
                    Intent mapIntent = new Intent(Intent.ACTION_VIEW, geoUri);
                    mapIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(mapIntent);
                    ret.put("ok", true);
                    ret.put("message", "مسیریاب برای «" + dest + "» باز شد.");
                    call.resolve(ret);
                    return;
                }
                case "open_wifi_settings":
                case "open_mobile_data_settings": {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        try {
                            Intent panel = new Intent("open_wifi_settings".equals(action)
                                    ? Settings.Panel.ACTION_WIFI
                                    : Settings.Panel.ACTION_INTERNET_CONNECTIVITY);
                            panel.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            ctx.startActivity(panel);
                            ret.put("ok", true);
                            ret.put("message", "پنل سریع اینترنت و وای‌فای باز شد.");
                            call.resolve(ret);
                            return;
                        } catch (Exception ignored) {
                        }
                    }
                    Intent wifiIntent = new Intent("open_wifi_settings".equals(action)
                            ? Settings.ACTION_WIFI_SETTINGS
                            : Settings.ACTION_WIRELESS_SETTINGS);
                    wifiIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(wifiIntent);
                    ret.put("ok", true);
                    ret.put("message", "تنظیمات اینترنت و شبکه باز شد.");
                    call.resolve(ret);
                    return;
                }
                case "open_bluetooth_settings": {
                    Intent btIntent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                    btIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(btIntent);
                    ret.put("ok", true);
                    ret.put("message", "تنظیمات بلوتوث گوشی باز شد.");
                    call.resolve(ret);
                    return;
                }
                case "open_location_settings": {
                    Intent locIntent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                    locIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(locIntent);
                    ret.put("ok", true);
                    ret.put("message", "تنظیمات مکان‌یاب (GPS) باز شد.");
                    call.resolve(ret);
                    return;
                }
                case "set_alarm": {
                    int h = hourArg != null ? Math.max(0, Math.min(23, hourArg)) : 7;
                    int m = minuteArg != null ? Math.max(0, Math.min(59, minuteArg)) : 0;
                    Intent alarmIntent = new Intent(AlarmClock.ACTION_SET_ALARM)
                            .putExtra(AlarmClock.EXTRA_HOUR, h)
                            .putExtra(AlarmClock.EXTRA_MINUTES, m)
                            .putExtra(AlarmClock.EXTRA_MESSAGE, !name.trim().isEmpty() ? name.trim() : "یادآور دستیار رفیقو")
                            .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                    alarmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(alarmIntent);
                    ret.put("ok", true);
                    ret.put("message", String.format("ساعت بیدارباش روی %02d:%02d در ساعت گوشی تنظیم شد.", h, m));
                    call.resolve(ret);
                    return;
                }
                case "set_timer": {
                    int totalSec = secondsArg != null && secondsArg > 0 ? secondsArg : 300;
                    Intent timerIntent = new Intent(AlarmClock.ACTION_SET_TIMER)
                            .putExtra(AlarmClock.EXTRA_LENGTH, totalSec)
                            .putExtra(AlarmClock.EXTRA_MESSAGE, !name.trim().isEmpty() ? name.trim() : "تایمر دستیار")
                            .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                    timerIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(timerIntent);
                    ret.put("ok", true);
                    ret.put("message", "تایمر روی " + (totalSec >= 60 ? (totalSec / 60) + " دقیقه" : totalSec + " ثانیه") + " در ساعت گوشی تنظیم شد.");
                    call.resolve(ret);
                    return;
                }
                case "brightness_up":
                case "brightness_down":
                case "brightness_max":
                case "brightness_min": {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.System.canWrite(ctx)) {
                        Intent writeIntent = new Intent(
                                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                                Uri.parse("package:" + ctx.getPackageName())
                        );
                        writeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(writeIntent);
                        ret.put("ok", false);
                        ret.put("needsWriteSettings", true);
                        ret.put("message", "برای تغییر نور صفحه، لطفاً در صفحه بازشده اجازه «تغییر تنظیمات سیستم» را روشن کنید.");
                        call.resolve(ret);
                        return;
                    }
                    ContentResolver cr = ctx.getContentResolver();
                    Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL);
                    int curr = Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS, 128);
                    int nextVal;
                    if ("brightness_max".equals(action)) nextVal = 255;
                    else if ("brightness_min".equals(action)) nextVal = 20;
                    else if ("brightness_up".equals(action)) nextVal = Math.min(255, curr + 55);
                    else nextVal = Math.max(15, curr - 55);
                    Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS, nextVal);
                    ret.put("ok", true);
                    ret.put("message", "نور صفحه نمایش تنظیم شد.");
                    call.resolve(ret);
                    return;
                }
                default: {
                    ret.put("ok", false);
                    ret.put("message", "عملیات ناشناخته: " + action);
                    call.resolve(ret);
                }
            }
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("message", "خطا در اجرای دستور روی گوشی: " + e.getMessage());
            call.resolve(ret);
        }
    }

    private static String normalizeAppName(String raw) {
        return raw == null ? "" : raw.toLowerCase()
                .replace("ي", "ی").replace("ك", "ک").replace("آ", "ا")
                .replace("\u200c", " ").replaceAll("\\s+", " ").trim();
    }

    /** Newest photo Refigho captured/edited, or the explicit chain path. */
    private File lastRefighoPhoto(Context ctx, String photoPath) {
        if (photoPath != null && !photoPath.trim().isEmpty()) {
            File f = new File(photoPath.trim());
            if (f.exists() && f.length() > 0) return f;
        }
        File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Refigho");
        File[] photos = dir.listFiles((d, n) -> n.endsWith(".jpg"));
        if (photos == null || photos.length == 0) return null;
        File newest = photos[0];
        for (File f : photos) if (f.lastModified() > newest.lastModified()) newest = f;
        return newest.length() > 0 ? newest : null;
    }

    private static String knownSharePackage(String query, String name) {
        String q = ((query == null ? "" : query) + " " + (name == null ? "" : name)).toLowerCase();
        if (q.contains("اینستا") || q.contains("instagram")) return "com.instagram.android";
        if (q.contains("تلگرام") || q.contains("telegram")) return "org.telegram.messenger";
        if (q.contains("واتس") || q.contains("whatsapp")) return "com.whatsapp";
        if (q.contains("روبیکا") || q.contains("rubika")) return "ir.resaneh1.iptv";
        if (q.contains("ایتا") || q.contains("eitaa")) return "ir.eitaa.messenger";
        if (q.contains("بله") || q.contains("bale")) return "ir.nasim";
        return null;
    }

    /**
     * Official share intents only — no Accessibility, no tapping inside the
     * target app. Instagram story uses its documented ADD_TO_STORY intent;
     * everything else is ACTION_SEND pinned to the target package when it
     * is installed, otherwise the system chooser. The final share/story
     * tap inside the target app always stays with the user.
     */
    private String sharePhotoToApp(Context ctx, File photo, String query, String name, String mode, String caption) {
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", photo);
        String pkg = knownSharePackage(query, name);
        boolean pkgInstalled = pkg != null
                && ctx.getPackageManager().getLaunchIntentForPackage(pkg) != null;
        String display = name != null && !name.trim().isEmpty() ? name.trim()
                : (query != null && !query.trim().isEmpty() ? query.trim() : "برنامه مقصد");

        if ("story".equals(mode) && "com.instagram.android".equals(pkg) && pkgInstalled) {
            try {
                Intent story = new Intent("com.instagram.share.ADD_TO_STORY");
                story.setDataAndType(uri, "image/jpeg");
                story.setPackage(pkg);
                story.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                story.putExtra("source_application", ctx.getPackageName());
                ctx.grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ctx.startActivity(story);
                return "عکس رو بردم اینستاگرام برای استوری؛ اونجا خودت دکمه انتشار رو بزن.";
            } catch (ActivityNotFoundException | SecurityException ignored) {
                // Fall through to the plain share intent below.
            }
        }

        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("image/jpeg");
        send.putExtra(Intent.EXTRA_STREAM, uri);
        if (caption != null && !caption.trim().isEmpty()) {
            send.putExtra(Intent.EXTRA_TEXT, caption.trim());
        }
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        send.setClipData(android.content.ClipData.newRawUri("Refigho photo", uri));
        try {
            if (pkgInstalled) {
                send.setPackage(pkg);
                ctx.grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ctx.startActivity(send);
                return "story".equals(mode)
                        ? "عکس رو بردم " + display + "؛ اونجا استوری رو انتخاب کن و دکمه انتشار رو خودت بزن."
                        : "عکس رو بردم " + display + "؛ ارسال نهایی رو خودت تأیید کن.";
            }
            Intent chooser = Intent.createChooser(send, "اشتراک‌گذاری عکس رفیقو");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);
            return "پنجره اشتراک‌گذاری رو باز کردم؛ " + display + " رو انتخاب کن.";
        } catch (ActivityNotFoundException e) {
            return null;
        }
    }

    /** Voice edits Refigho applies to its own last photo, then re-saves. */
    private File applyPhotoEdits(Context ctx, File source, String opsCsv) throws Exception {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(source.getAbsolutePath(), bounds);
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1600) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeFile(source.getAbsolutePath(), opts);
        if (bmp == null) return null;

        String[] ops = opsCsv == null ? new String[0] : opsCsv.split(",");
        for (String rawOp : ops) {
            String op = rawOp.trim();
            if (op.isEmpty()) continue;
            Bitmap next = null;
            switch (op) {
                case "grayscale":
                case "brighten":
                case "darken": {
                    ColorMatrix cm = new ColorMatrix();
                    if ("grayscale".equals(op)) cm.setSaturation(0f);
                    else {
                        float f = "brighten".equals(op) ? 1.25f : 0.75f;
                        cm.set(new float[]{f,0,0,0,0, 0,f,0,0,0, 0,0,f,0,0, 0,0,0,1,0});
                    }
                    next = Bitmap.createBitmap(bmp.getWidth(), bmp.getHeight(), Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(next);
                    Paint paint = new Paint();
                    paint.setColorFilter(new ColorMatrixColorFilter(cm));
                    canvas.drawBitmap(bmp, 0, 0, paint);
                    break;
                }
                case "rotate90": {
                    Matrix m = new Matrix();
                    m.postRotate(90f);
                    next = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                    break;
                }
                case "flip": {
                    Matrix m = new Matrix();
                    m.postScale(-1f, 1f);
                    next = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                    break;
                }
                case "crop_square": {
                    int side = Math.min(bmp.getWidth(), bmp.getHeight());
                    next = Bitmap.createBitmap(bmp, (bmp.getWidth() - side) / 2,
                            (bmp.getHeight() - side) / 2, side, side);
                    break;
                }
                default:
                    break;
            }
            if (next != null && next != bmp) {
                bmp.recycle();
                bmp = next;
            }
        }

        File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Refigho");
        if (!dir.exists() && !dir.mkdirs()) return null;
        File out = new File(dir, "Refigho_edit_" + System.currentTimeMillis() + ".jpg");
        try (FileOutputStream fos = new FileOutputStream(out)) {
            bmp.compress(Bitmap.CompressFormat.JPEG, 92, fos);
        }
        bmp.recycle();
        publishPhotoToGallery(ctx, out);
        return out;
    }

    /** Copy into MediaStore Pictures/Refigho so gallery & Instagram see it. */
    private void publishPhotoToGallery(Context ctx, File photo) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || photo == null || !photo.exists()) return;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, photo.getName());
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Refigho");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            Uri uri = ctx.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return;
            try (FileInputStream fis = new FileInputStream(photo);
                 OutputStream os = ctx.getContentResolver().openOutputStream(uri)) {
                if (os != null) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = fis.read(buf)) != -1) os.write(buf, 0, n);
                }
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            ctx.getContentResolver().update(uri, values, null, null);
        } catch (Throwable ignored) {
            // Gallery copy is best-effort; the app-private file still shares.
        }
    }

    private boolean launchInstalledAppByQuery(Context ctx, String rawQuery) {
        if (rawQuery == null || rawQuery.trim().isEmpty()) return false;
        String q = rawQuery.trim().toLowerCase()
                .replace("ي", "ی")
                .replace("ك", "ک")
                .replace("‌", " ");
        PackageManager pm = ctx.getPackageManager();

        List<String> keywords = new ArrayList<>();
        keywords.add(q);
        List<String> preferredPackages = new ArrayList<>();

        if (q.contains("تلگرام") || q.contains("telegram")) {
            keywords.add("telegram");
            preferredPackages.add("org.telegram.messenger");
            preferredPackages.add("org.telegram.plus");
            preferredPackages.add("org.thunderdog.challegram");
        } else if (q.contains("واتساپ") || q.contains("واتس") || q.contains("whatsapp")) {
            keywords.add("whatsapp");
            preferredPackages.add("com.whatsapp");
            preferredPackages.add("com.whatsapp.w4b");
        } else if (q.contains("اینستا") || q.contains("instagram")) {
            keywords.add("instagram");
            preferredPackages.add("com.instagram.android");
        } else if (q.contains("ایتا") || q.contains("eitaa")) {
            keywords.add("eitaa");
            preferredPackages.add("ir.eitaa.messenger");
        } else if (q.contains("روبیکا") || q.contains("rubika")) {
            keywords.add("rubika");
            preferredPackages.add("ir.resaneh1.iptv");
        } else if (q.contains("بله") || q.contains("bale")) {
            keywords.add("bale");
            preferredPackages.add("ir.nasim");
        } else if (q.contains("اسنپ فود") || q.contains("اسنپ مارکت") || q.contains("اسنپ پی")) {
            keywords.add(q);
        } else if (q.contains("اسنپ") || q.contains("snapp")) {
            keywords.add("snapp");
            preferredPackages.add("cab.snapp.passenger");
        } else if (q.contains("نشان") || q.contains("neshan")) {
            keywords.add("neshan");
            preferredPackages.add("org.rajman.neshan.traffic.navigator");
        } else if (q.contains("بلد") || q.contains("balad")) {
            keywords.add("balad");
            preferredPackages.add("ir.balad");
        } else if (q.contains("گوگل مپ") || q.contains("نقشه") || q.contains("map")) {
            keywords.add("maps");
            preferredPackages.add("com.google.android.apps.maps");
        } else if (q.contains("دیوار") || q.contains("divar")) {
            keywords.add("divar");
            preferredPackages.add("ir.divar");
        } else if (q.contains("دیجی") || q.contains("digikala")) {
            keywords.add("digikala");
            preferredPackages.add("com.digikala");
        } else if (q.contains("یوتیوب") || q.contains("youtube")) {
            keywords.add("youtube");
            preferredPackages.add("com.google.android.youtube");
        } else if (q.contains("کروم") || q.contains("مرورگر") || q.contains("chrome")) {
            keywords.add("chrome");
            preferredPackages.add("com.android.chrome");
        } else if (q.contains("ماشین حساب") || q.contains("حساب") || q.contains("calculator")) {
            keywords.add("calculator");
            keywords.add("calc");
            preferredPackages.add("com.miui.calculator");
            preferredPackages.add("com.google.android.calculator");
        } else if (q.contains("گالری") || q.contains("عکسها") || q.contains("gallery") || q.contains("photos")) {
            keywords.add("gallery");
            keywords.add("photos");
            preferredPackages.add("com.miui.gallery");
            preferredPackages.add("com.google.android.apps.photos");
        } else if (q.contains("تنظیمات") || q.contains("settings")) {
            keywords.add("settings");
            preferredPackages.add("com.android.settings");
        } else if (q.contains("بازار") || q.contains("bazaar")) {
            keywords.add("bazaar");
            preferredPackages.add("com.farsitel.bazaar");
        } else if (q.contains("مایکت") || q.contains("myket")) {
            keywords.add("myket");
            preferredPackages.add("ir.mservices.market");
        } else if (q.contains("آپارات") || q.contains("aparat")) {
            keywords.add("aparat");
            preferredPackages.add("com.aparat");
        } else if (q.contains("فیلیمو") || q.contains("filimo")) {
            keywords.add("filimo");
            preferredPackages.add("com.filimo.android");
        } else if (q.contains("نماوا") || q.contains("namava")) {
            keywords.add("namava");
            preferredPackages.add("com.namava");
        } else if (q.contains("سروش") || q.contains("soroush")) {
            keywords.add("soroush");
            preferredPackages.add("mobi.mmdt.ott");
        } else if (q.contains("شیپور") || q.contains("sheypoor")) {
            keywords.add("sheypoor");
        } else if (q.contains("تپسی") || q.contains("tapsi")) {
            keywords.add("tapsi");
        } else if (q.contains("بانک") || q.contains("بام") || q.contains("بلو") || q.contains("ویپاد")) {
            // Mobile-banking labels vary per bank; label matching below
            // (exact label first) finds the installed one by its real name.
            keywords.add(q.replace("همراه ", "").trim());
        } else if (q.contains("ساعت") || q.contains("clock") || q.contains("آلارم")) {
            keywords.add("clock");
            preferredPackages.add("com.android.deskclock");
            preferredPackages.add("com.google.android.deskclock");
        }

        for (String pkg : preferredPackages) {
            Intent launch = pm.getLaunchIntentForPackage(pkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                return true;
            }
        }

        Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
        mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);
        String bestPkg = null;
        int bestScore = 0;
        for (ResolveInfo ri : apps) {
            String pkg = ri.activityInfo != null ? ri.activityInfo.packageName : "";
            if (pkg.isEmpty() || pkg.equals(ctx.getPackageName())) continue;
            CharSequence labelCs = ri.loadLabel(pm);
            String label = normalizeAppName(labelCs != null ? labelCs.toString() : "");
            String pkgNorm = pkg.toLowerCase();
            for (String kw : keywords) {
                String k = normalizeAppName(kw);
                if (k.isEmpty()) continue;
                int score = 0;
                if (!label.isEmpty() && label.equals(k)) score = 100;
                else if (!label.isEmpty() && label.startsWith(k)) score = 80;
                else if (!label.isEmpty() && k.length() >= 3 && label.contains(k)) score = 60;
                else if (k.length() >= 3 && pkgNorm.contains(k.replace(" ", ""))) score = 40;
                if (score > bestScore) {
                    bestScore = score;
                    bestPkg = pkg;
                }
            }
        }
        if (bestPkg != null) {
            Intent launch = pm.getLaunchIntentForPackage(bestPkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                return true;
            }
        }
        return false;
    }

    private String stopRecorderQuietly(boolean saveToPublicMusic) {
        File recordedFile = activeRecorderTempFile;
        if (activeRecorder != null) {
            try {
                activeRecorder.stop();
            } catch (Exception ignored) {
            }
            try {
                activeRecorder.release();
            } catch (Exception ignored) {
            }
            activeRecorder = null;
        }
        activeRecorderTempFile = null;

        if (!saveToPublicMusic || recordedFile == null || !recordedFile.exists() || recordedFile.length() == 0) {
            return null;
        }

        Context ctx = getContext();
        String fileName = recordedFile.getName();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Audio.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Audio.Media.MIME_TYPE, "audio/mp4");
                values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/Refigho");
                values.put(MediaStore.Audio.Media.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (FileInputStream fis = new FileInputStream(recordedFile);
                         OutputStream os = resolver.openOutputStream(uri)) {
                        if (os != null) {
                            byte[] buf = new byte[4096];
                            int n;
                            while ((n = fis.read(buf)) != -1) {
                                os.write(buf, 0, n);
                            }
                            os.flush();
                        }
                    }
                    values.clear();
                    values.put(MediaStore.Audio.Media.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    return "Music/Refigho/" + fileName;
                }
            } else {
                File outDir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_MUSIC), "Refigho");
                if (!outDir.exists()) outDir.mkdirs();
                File dest = new File(outDir, fileName);
                try (FileInputStream fis = new FileInputStream(recordedFile);
                     FileOutputStream fos = new FileOutputStream(dest)) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = fis.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                    }
                }
                return dest.getAbsolutePath();
            }
        } catch (Exception ignored) {
        }
        return recordedFile.getAbsolutePath();
    }


    @PluginMethod
    public void openAppInfoSettings(PluginCall call) {
        boolean launched = openAppDetailsInternal(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", launched);
        call.resolve(ret);
    }

    @PluginMethod
    public void openXiaomiOtherPermissions(PluginCall call) {
        Context ctx = getContext();
        boolean launched = false;
        try {
            Intent permIntent = new Intent("miui.intent.action.APP_PERM_EDITOR");
            permIntent.setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity");
            permIntent.putExtra("extra_pkgname", ctx.getPackageName());
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(permIntent);
            launched = true;
        } catch (Exception ignored) {
            try {
                Intent permIntent2 = new Intent("miui.intent.action.APP_PERM_EDITOR");
                permIntent2.putExtra("extra_pkgname", ctx.getPackageName());
                permIntent2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent2);
                launched = true;
            } catch (Exception ignored2) {
                launched = openAppDetailsInternal(ctx);
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", launched);
        call.resolve(ret);
    }

    private boolean openAppDetailsInternal(Context ctx) {
        try {
            Intent detailsIntent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + ctx.getPackageName())
            );            detailsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(detailsIntent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void setKeepAliveService(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context ctx = getContext();
        if (enabled) {
            KeepAliveForegroundService.start(ctx);
        } else {
            KeepAliveForegroundService.stop(ctx);
        }
        JSObject ret = new JSObject();
        ret.put("running", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void startWakeWordService(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("message", "برای گوش‌به‌زنگ بودن، اجازه میکروفون لازم است.");
            call.resolve(ret);
            return;
        }
        String assistantName = call.getString("assistantName", "رفیقو");
        boolean started = WakeWordForegroundService.start(ctx, assistantName);
        JSObject ret = new JSObject();
        ret.put("ok", started);
        if (!started) ret.put("message", "شروع سرویس شنود ممکن نشد؛ برنامه را باز نگه دارید و دوباره تلاش کنید.");
        call.resolve(ret);
    }

    @PluginMethod
    public void stopWakeWordService(PluginCall call) {
        WakeWordForegroundService.stop(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getWakeWordStatus(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("wake_word_enabled", false);
        String state = prefs.getString("wake_service_state", enabled ? "preparing" : "stopped");
        String error = prefs.getString("wake_service_error", "");
        boolean modelReady = WakeWordForegroundService.isOfflineModelReady(ctx);
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        ret.put("state", state != null ? state : "stopped");
        ret.put("error", error != null ? error : "");
        ret.put("modelReady", modelReady);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingWakeCommand(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String command = prefs.getString("pending_wake_command", "");
        prefs.edit().remove("pending_wake_command").remove("pending_wake_command_at").apply();
        JSObject ret = new JSObject();
        ret.put("command", command == null ? "" : command);
        call.resolve(ret);
    }

    @PluginMethod
    public void setServerBaseUrl(PluginCall call) {
        String url = call.getString("url", "");
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        if (url != null && !url.trim().isEmpty()) {
            prefs.edit().putString("server_base_url", url.trim().replaceAll("/+$", "")).apply();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void precacheNativeAudio(PluginCall call) {
        String text = call.getString("text", "");
        String voiceName = call.getString("voiceName", "Kore");
        String audioBase64 = call.getString("audioBase64", "");
        boolean saved = false;
        if (text != null && !text.trim().isEmpty() && audioBase64 != null && !audioBase64.isEmpty()) {
            try {
                byte[] wavBytes = Base64.decode(audioBase64, Base64.DEFAULT);
                saved = CallAnnouncerService.saveWavToCache(getContext(), text, voiceName, wavBytes);
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", saved);
        call.resolve(ret);
    }

    @PluginMethod
    public void setAnnounceToggles(PluginCall call) {
        boolean announceCalls = Boolean.TRUE.equals(call.getBoolean("announceCalls", true));
        boolean announceSms = Boolean.TRUE.equals(call.getBoolean("announceSms", true));
        boolean announceSchedules = Boolean.TRUE.equals(call.getBoolean("announceSchedules", true));
        boolean autoOpenMorning = Boolean.TRUE.equals(call.getBoolean("autoOpenMorning", true));
        String defaultGender = call.getString("defaultGender", "female");
        String defaultVoice = call.getString("defaultVoice", "male".equals(defaultGender) ? "Charon" : "Kore");
        boolean preferOfflineSpeech = Boolean.TRUE.equals(call.getBoolean("preferOfflineSpeech", false));
        String preferredOfflineEngine = call.getString("preferredOfflineEngine", "ava_gyro");
        boolean notificationsEnabled = Boolean.TRUE.equals(call.getBoolean("notificationsEnabled", true));
        boolean reminderVolumeBoost = Boolean.TRUE.equals(call.getBoolean("reminderVolumeBoost", true));
        Double rateDouble = call.getDouble("speechRate", 1.0);
        float speechRate = rateDouble != null ? Math.max(0.65f, Math.min(1.5f, rateDouble.floatValue())) : 1.0f;

        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean("announce_calls_enabled", announceCalls)
                .putBoolean("announce_sms_enabled", announceSms)
                .putBoolean("announce_schedules_enabled", announceSchedules)
                .putBoolean("auto_open_morning_enabled", autoOpenMorning)
                .putString("default_voice_gender", "male".equals(defaultGender) ? "male" : "female")
                .putString("default_voice_name", defaultVoice != null && !defaultVoice.trim().isEmpty() ? defaultVoice.trim() : "Kore")
                .putBoolean("prefer_offline_speech", preferOfflineSpeech)
                .putString("preferred_offline_engine", preferredOfflineEngine != null && !preferredOfflineEngine.trim().isEmpty() ? preferredOfflineEngine.trim() : "ava_gyro")
                .putFloat("speech_rate", speechRate)
                .putBoolean("notifications_enabled", notificationsEnabled)
                .putBoolean("reminder_volume_boost_enabled", reminderVolumeBoost)
                .apply();

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setSmsAnnouncementPolicy(PluginCall call) {
        String blockedSenders = call.getString("blockedSenders", "");
        String blockedKeywords = call.getString("blockedKeywords", "");
        String importantSenders = call.getString("importantSenders", "");
        Integer quietHours = call.getInt("quietHours", 0);
        Boolean summarize = call.getBoolean("summarize", true);
        Boolean filterOperatorPromotions = call.getBoolean("filterOperatorPromotions", true);
        Boolean skipBankAndOtp = call.getBoolean("skipBankAndOtp", true);
        long quietUntil = quietHours != null && quietHours > 0
                ? System.currentTimeMillis() + Math.min(24, quietHours) * 60L * 60L * 1000L : 0L;
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putString("sms_blocked_senders", blockedSenders != null ? blockedSenders : "")
                .putString("sms_blocked_keywords", blockedKeywords != null ? blockedKeywords : "")
                .putString("sms_important_senders", importantSenders != null ? importantSenders : "")
                .putBoolean("sms_summarize", summarize == null || summarize)
                .putBoolean("sms_filter_operator_promotions", filterOperatorPromotions == null || filterOperatorPromotions)
                .putBoolean("sms_skip_bank_and_otp", skipBankAndOtp == null || skipBankAndOtp)
                .putLong("sms_quiet_until", quietUntil)
                .apply();
        SmsPromptActionReceiver.replaceBlockedSendersFromPolicy(
                getContext(), blockedSenders != null ? blockedSenders : "");
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("quietUntil", quietUntil);
        call.resolve(ret);
    }

    @PluginMethod
    public void getBlockedSmsSenders(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String raw = prefs.getString("sms_blocked_senders", "");
        JSONArray senders = new JSONArray();
        if (raw != null) {
            for (String item : raw.split("[\\n,;]+")) {
                String value = item == null ? "" : item.trim();
                if (!value.isEmpty()) senders.put(value);
            }
        }
        JSObject result = new JSObject();
        result.put("senders", senders);
        call.resolve(result);
    }


    @PluginMethod
    public void getSmsAndCallProtectionPolicy(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("blockedSenders", prefs.getString("sms_blocked_senders", ""));
        ret.put("blockedEntriesJson", SmsPromptActionReceiver.getBlockedEntriesJson(getContext()));
        ret.put("blockedKeywords", prefs.getString("sms_blocked_keywords", "تبریک برنده شدید\nجایزه رایگان\nخرید شارژ\nوام فوری"));
        ret.put("importantSenders", prefs.getString("sms_important_senders", ""));
        ret.put("quietUntil", prefs.getLong("sms_quiet_until", 0L));
        ret.put("summarize", prefs.getBoolean("sms_summarize", true));
        ret.put("filterOperatorPromotions", prefs.getBoolean("sms_filter_operator_promotions", true));
        ret.put("skipBankAndOtp", prefs.getBoolean("sms_skip_bank_and_otp", true));
        ret.put("callScamWarningEnabled", prefs.getBoolean("call_scam_warning_enabled", true));
        ret.put("callWarnUnsaved", prefs.getBoolean("call_warn_unsaved", true));
        ret.put("announceNotificationsEnabled", prefs.getBoolean("announce_notifications_enabled", false));
        String enabledListeners = Settings.Secure.getString(
                getContext().getContentResolver(), "enabled_notification_listeners");
        ret.put("notificationListenerGranted",
                enabledListeners != null && enabledListeners.contains(getContext().getPackageName()));
        ret.put("usageAccessGranted", ForegroundAppDetector.hasUsageAccess(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setCallProtectionPolicy(PluginCall call) {
        Boolean scamWarning = call.getBoolean("callScamWarningEnabled", true);
        Boolean warnUnsaved = call.getBoolean("callWarnUnsaved", true);
        Boolean announceNotifications = call.getBoolean("announceNotificationsEnabled", false);
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean("call_scam_warning_enabled", scamWarning == null || scamWarning)
                .putBoolean("call_warn_unsaved", warnUnsaved == null || warnUnsaved)
                .putBoolean("announce_notifications_enabled", announceNotifications != null && announceNotifications)
                .commit();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAnnounceAccessSettings(PluginCall call) {
        String kind = call.getString("kind", "notifications");
        Intent intent = "usage".equals(kind)
                ? new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
                : new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("باز کردن تنظیمات دسترسی ممکن نشد.");
        }
    }

    @PluginMethod
    public void addBlockedEntry(PluginCall call) {
        String key = call.getString("key", "");
        String label = call.getString("label", key);
        String type = call.getString("type", "manual");
        boolean ok = SmsPromptActionReceiver.addBlockedEntry(getContext(), key, label, type);
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        ret.put("blockedSenders", prefs.getString("sms_blocked_senders", ""));
        ret.put("blockedEntriesJson", SmsPromptActionReceiver.getBlockedEntriesJson(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void removeBlockedEntry(PluginCall call) {
        String key = call.getString("key", "");
        boolean ok = SmsPromptActionReceiver.removeBlockedEntry(getContext(), key);
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        ret.put("blockedSenders", prefs.getString("sms_blocked_senders", ""));
        ret.put("blockedEntriesJson", SmsPromptActionReceiver.getBlockedEntriesJson(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void syncCallers(PluginCall call) {
        String json = call.getString("callersJson", "[]");
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit().putString("callers_json", json).apply();
        JSObject ret = new JSObject();
        ret.put("count", json != null ? json.length() : 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveLearnedPhonetics(PluginCall call) {
        String phoneticsJson = call.getString("phoneticsJson", "{}");
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        int count = 0;
        try {
            JSONObject incoming = new JSONObject(phoneticsJson != null ? phoneticsJson : "{}");
            JSONObject existing = new JSONObject(prefs.getString("learned_phonetics_json", "{}"));
            JSONArray keys = incoming.names();
            if (keys != null) {
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    String v = incoming.optString(k, "").trim();
                    if (!k.trim().isEmpty() && !v.isEmpty()) {
                        existing.put(k.trim().toLowerCase(), v);
                        count++;
                    }
                }
            }
            prefs.edit().putString("learned_phonetics_json", existing.toString()).apply();
        } catch (Exception ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", count);
        call.resolve(ret);
    }

    @PluginMethod
    public void readDeviceContacts(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            if (getActivity() != null) {
                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.READ_CONTACTS}, PERM_REQ_CODE);
            }
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("permissionRequired", true);
            ret.put("contactsJson", "[]");
            call.resolve(ret);
            return;
        }

        Map<String, JSONObject> byName = new LinkedHashMap<>();
        JSONObject phoneToNameMap = new JSONObject();
        JSONObject offlinePhoneticMap = new JSONObject();

        String[] projection = new String[]{
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
        };
        try (Cursor c = ctx.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
        )) {
            if (c != null) {
                int nameIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                while (c.moveToNext() && byName.size() < 1500) {
                    String rawName = nameIdx >= 0 ? c.getString(nameIdx) : "";
                    String rawPhone = numIdx >= 0 ? c.getString(numIdx) : "";
                    String cleanName = rawName != null ? rawName.trim() : "";
                    if (cleanName.isEmpty()) continue;

                    String phoneKey = FinglishPhoneticHelper.normalizePhoneKey(rawPhone);
                    if (phoneKey.length() >= 7) {
                        phoneToNameMap.put(phoneKey, cleanName);
                    }

                    String nameKey = cleanName.toLowerCase();
                    if (!byName.containsKey(nameKey)) {
                        String phonetic = cleanName.matches("(?s).*[A-Za-z].*")
                                ? FinglishPhoneticHelper.transliterateToPersianPhonetic(cleanName)
                                : cleanName;
                        JSONObject item = new JSONObject();
                        item.put("name", cleanName);
                        item.put("phone", rawPhone != null ? rawPhone.trim() : "");
                        item.put("persianPhonetic", phonetic);
                        byName.put(nameKey, item);
                        offlinePhoneticMap.put(nameKey, phonetic);
                    }
                }
            }
        } catch (Exception ignored) {
        }

        SharedPreferences prefs = ctx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        try {
            JSONObject existingLearned = new JSONObject(prefs.getString("learned_phonetics_json", "{}"));
            JSONArray keys = offlinePhoneticMap.names();
            if (keys != null) {
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.getString(i);
                    if (!existingLearned.has(k)) {
                        existingLearned.put(k, offlinePhoneticMap.getString(k));
                    } else {
                        String savedVal = existingLearned.optString(k, "").trim();
                        if (!savedVal.isEmpty() && byName.containsKey(k)) {
                            byName.get(k).put("persianPhonetic", savedVal);
                        }
                    }
                }
            }
            prefs.edit()
                    .putString("synced_phone_name_json", phoneToNameMap.toString())
                    .putString("learned_phonetics_json", existingLearned.toString())
                    .apply();
        } catch (Exception ignored) {
        }

        JSONArray arr = new JSONArray(byName.values());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", arr.length());
        ret.put("contactsJson", arr.toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void syncSchedules(PluginCall call) {
        String json = call.getString("schedulesJson", "[]");
        SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit().putString("schedules_json", json).apply();
        ScheduleAlarmHelper.rescheduleAll(getContext());
        JSObject ret = new JSObject();
        ret.put("count", json != null ? json.length() : 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void wasScheduleFiredNatively(PluginCall call) {
        String scheduleId = call.getString("scheduleId", "");
        String todayKey = call.getString("todayKey", "");
        boolean fired = false;
        if (scheduleId != null && !scheduleId.isEmpty() && todayKey != null && !todayKey.isEmpty()) {
            SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
            String recordedDay = prefs.getString("fired_today_" + scheduleId, "");
            fired = todayKey.equals(recordedDay);
        }
        JSObject ret = new JSObject();
        ret.put("fired", fired);
        call.resolve(ret);
    }

    @PluginMethod
    public void markScheduleFiredNatively(PluginCall call) {
        String scheduleId = call.getString("scheduleId", "");
        String todayKey = call.getString("todayKey", "");        if (scheduleId != null && !scheduleId.isEmpty() && todayKey != null && !todayKey.isEmpty()) {
            SharedPreferences prefs = getContext().getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
            prefs.edit()
                    .putString("fired_today_" + scheduleId, todayKey)
                    .putLong("fired_ms_" + todayKey + "_" + scheduleId, System.currentTimeMillis())
                    .commit();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopNativeAudio(PluginCall call) {
        CallAnnouncerService.stopActive(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveBackupJson(PluginCall call) {
        String filename = call.getString("filename", "refigho-backup.json");
        String content = call.getString("content", "");
        boolean shareAfter = Boolean.TRUE.equals(call.getBoolean("shareAfter", false));

        if (content == null || content.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "محتوای فایل خالی است.");
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        String safeName = (filename != null && !filename.trim().isEmpty())
                ? filename.replaceAll("[^A-Za-z0-9._-]", "_")
                : "refigho-backup.json";

        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        boolean savedToDownloads = false;
        String displayPath = "Download/Refigho/" + safeName;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Refigho");
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (itemUri != null) {
                    try (OutputStream os = resolver.openOutputStream(itemUri)) {
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                            savedToDownloads = true;
                        }
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(itemUri, values, null, null);
                }
            } else {
                File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Refigho");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    savedToDownloads = true;
                }
                displayPath = outFile.getAbsolutePath();
            }
        } catch (Exception ignored) {
        }

        boolean shared = false;
        if (shareAfter) {
            try {
                File shareDir = new File(ctx.getCacheDir(), "backups");
                if (!shareDir.exists()) shareDir.mkdirs();
                File cacheFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                    fos.write(bytes);
                }
                Uri contentUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", cacheFile);
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType("*/*");
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(shareIntent, "ذخیره یا ارسال فایل پشتیبان رفیقو");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
                shared = true;
            } catch (Exception ignored) {
            }
        }

        JSObject ret = new JSObject();
        ret.put("ok", savedToDownloads || shared);
        ret.put("savedPath", displayPath);
        ret.put("shared", shared);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickJsonFileNative(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            startActivityForResult(call, intent, "handlePickJsonResult");
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "امکان باز کردن انتخابگر فایل وجود نداشت.");
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void handlePickJsonResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri uri = result.getData().getData();
        String fileName = "backup.json";
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) fileName = c.getString(idx);
            }
        } catch (Exception ignored) {
        }

        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) throw new Exception("Empty input stream");
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
            String text = new String(baos.toByteArray(), StandardCharsets.UTF_8);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("name", fileName);
            ret.put("content", text);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "امکان خواندن فایل انتخاب‌شده نبود.");
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void handleCameraCaptureResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("message", "عکس گرفته شد و در پوشه تصاویر رفیقو ذخیره شد.");
            File photoDir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Refigho");
            File[] photos = photoDir.listFiles((dir, name) -> name.endsWith(".jpg"));
            if (photos != null && photos.length > 0) {
                File newest = photos[0];
                for (File f : photos) if (f.lastModified() > newest.lastModified()) newest = f;
                ret.put("savedPath", newest.getAbsolutePath());
                publishPhotoToGallery(getContext(), newest);
            }
            call.resolve(ret);
        } else {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("cancelled", true);
            ret.put("message", "عکس‌گرفتن لغو شد.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void speakOfflineNeuralPersian(PluginCall call) {
        String text = call.getString("text", "");
        Double rateValue = call.getDouble("rate", 1.0);
        float rate = rateValue != null ? rateValue.floatValue() : 1.0f;
        if (text == null || text.trim().isEmpty()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "متن خالی است.");
            call.resolve(result);
            return;
        }
        new Thread(() -> {
            boolean ok = false;
            try {
                ok = OfflinePersianTts.speak(getContext(), text, rate);
            } catch (Throwable ignored) {
                // A native/R8 Error in the TTS stack must never kill the app.
            }
            JSObject result = new JSObject();
            result.put("ok", ok);
            if (!ok) result.put("error", "موتور عصبی آفلاین فارسی آماده نیست یا نتوانست صدا تولید کند.");
            mainHandler.post(() -> call.resolve(result));
        }, "RefighoOfflinePersianTTS").start();
    }

    @PluginMethod
    public void getOfflineEngineStatuses(PluginCall call) {
        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
            try {
                String activeId = OfflinePersianTts.getActiveEngineId(appCtx);
                String enginesJson = OfflinePersianTts.getStatusesJson(appCtx);
                JSObject result = new JSObject();
                result.put("ok", true);
                result.put("activeEngineId", activeId);
                result.put("enginesJson", enginesJson);
                mainHandler.post(() -> call.resolve(result));
            } catch (Throwable e) {
                JSObject result = new JSObject();
                result.put("ok", false);
                result.put("error", e.getMessage() != null ? e.getMessage() : "خطا در بررسی وضعیت موتورها");
                mainHandler.post(() -> call.resolve(result));
            }
        }, "RefighoOfflineStatuses").start();
    }

    @PluginMethod
    public void installOfflineEngine(PluginCall call) {
        final String engineId = call.getString("engineId", "");
        if (engineId == null || engineId.trim().isEmpty()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "شناسه موتور نامعتبر است.");
            call.resolve(result);
            return;
        }
        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
          try {
            kotlin.Pair<Boolean, String> outcome = OfflinePersianTts.installEngine(
                    appCtx,
                    engineId.trim(),
                    (id, got, total, stage) -> {
                        JSObject evt = new JSObject();
                        evt.put("engineId", id);
                        evt.put("bytesDownloaded", got);
                        evt.put("totalBytes", total);
                        evt.put("stage", stage);
                        mainHandler.post(() -> notifyListeners("offlineTtsProgress", evt));
                    }
            );
            JSObject result = new JSObject();
            result.put("ok", Boolean.TRUE.equals(outcome.getFirst()));
            if (outcome.getSecond() != null) {
                result.put("error", outcome.getSecond());
            }
            mainHandler.post(() -> call.resolve(result));
          } catch (Throwable ignored) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "خطا در نصب موتور صوتی");
            mainHandler.post(() -> call.resolve(result));
          }
        }, "RefighoInstallOfflineTTS").start();
    }

    @PluginMethod
    public void deleteOfflineEngine(PluginCall call) {
        String engineId = call.getString("engineId", "");
        boolean ok = engineId != null && OfflinePersianTts.deleteEngine(getContext().getApplicationContext(), engineId.trim());
        JSObject result = new JSObject();
        result.put("ok", ok);
        call.resolve(result);
    }

    @PluginMethod
    public void setActiveOfflineEngine(PluginCall call) {
        String engineId = call.getString("engineId", "");
        Context appCtx = getContext().getApplicationContext();
        boolean ok = engineId != null && OfflinePersianTts.setActiveEngineId(appCtx, engineId.trim());
        if (ok) {
            appCtx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE)
                    .edit()
                    .putString("preferred_offline_engine", engineId.trim())
                    .apply();
        }
        JSObject result = new JSObject();
        result.put("ok", ok);
        call.resolve(result);
    }

    @PluginMethod
    public void speakOfflineEngine(PluginCall call) {
        final String engineId = call.getString("engineId");
        final String text = call.getString("text", "");
        final Double rateValue = call.getDouble("rate", 1.0);
        final float rate = rateValue != null ? rateValue.floatValue() : 1.0f;
        final Boolean goftari = call.hasOption("goftari") ? call.getBoolean("goftari") : null;

        if (text == null || text.trim().isEmpty()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "متن خالی است.");
            call.resolve(result);
            return;
        }

        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
          try {
            OfflinePersianTts.SpeakResult res = OfflinePersianTts.speakWithEngine(
                    appCtx,
                    engineId != null && !engineId.trim().isEmpty() ? engineId.trim() : null,
                    text,
                    rate,
                    goftari
            );
            JSObject result = new JSObject();
            result.put("ok", res.getOk());
            result.put("engineId", res.getEngineId());
            result.put("synthesisMs", res.getSynthesisMs());
            result.put("durationSec", res.getDurationSec());
            result.put("rtf", res.getRtf());
            if (res.getError() != null) {
                result.put("error", res.getError());
            }
            mainHandler.post(() -> call.resolve(result));
          } catch (Throwable ignored) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "خطا در اجرای موتور صوتی");
            mainHandler.post(() -> call.resolve(result));
          }
        }, "RefighoSpeakOfflineEngine").start();
    }

    @PluginMethod
    public void speakNativeBilingual(PluginCall call) {
        String text = call.getString("text", "");
        String gender = call.getString("gender", "female");
        Double rateDouble = call.getDouble("rate", 1.0);
        float rate = rateDouble != null ? rateDouble.floatValue() : 1.0f;

        if (text == null || text.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }

        BilingualSpeechHelper.speak(getContext(), text, "male".equals(gender), rate, false, success -> {
            JSObject ret = new JSObject();
            ret.put("ok", success);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void testNativeCallAnnouncement(PluginCall call) {
        String name = call.getString("name", "همراه جان");
        String script = call.getString("script", "تماس ورودی از طرف همراه جان");
        String gender = call.getString("gender", "female");
        String voiceName = call.getString("voiceName", "male".equals(gender) ? "Charon" : "Kore");

        CallAnnouncerService.announce(getContext(), "تست تماس: " + name, script, voiceName, "male".equals(gender), 1, true);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testNativeSmsAnnouncement(PluginCall call) {
        String sender = call.getString("sender", "همراه جان");
        String body = call.getString("body", "سلام، یادت نره امروز استراحت کنی");
        String gender = call.getString("gender", "female");
        String voiceName = call.getString("voiceName", "male".equals(gender) ? "Charon" : "Kore");

        Context ctx = getContext();
        String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(ctx, sender, body, "پیامک جدید");
        String notifLabel = SmsAnnouncementPolicy.isNumericOrShortcodeSender(sender)
                ? "تست پیامک"
                : ("تست پیامک: " + sender);
        CallAnnouncerService.announce(ctx, notifLabel, spoken, voiceName, "male".equals(gender), 1, false);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("error", "نشانی خالی است.");
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);            ret.put("error", e.getMessage() != null ? e.getMessage() : "امکان باز کردن لینک در برنامه خارجی نبود.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void searchWebNative(PluginCall call) {
        final String query = call.getString("query", "");
        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
            JSONObject res = NativeWebSearchHelper.search(appCtx, query);
            JSObject ret;
            try {
                ret = JSObject.fromJSONObject(res);
            } catch (Exception e) {
                ret = new JSObject();
                ret.put("ok", res.optBoolean("ok", false));
                ret.put("offline", res.optBoolean("offline", false));
                ret.put("needsQuery", res.optBoolean("needsQuery", false));
                ret.put("query", res.optString("query", query));
                ret.put("replyText", res.optString("replyText", ""));
                ret.put("linksJson", res.optString("linksJson", "[]"));
                ret.put("error", res.optString("error", ""));
            }
            final JSObject finalRet = ret;
            mainHandler.post(() -> call.resolve(finalRet));
        }, "RefighoWebSearch").start();
    }

    @PluginMethod
    public void checkConnectivityNative(PluginCall call) {
        final String url = call.getString("url", "");
        final Context appCtx = getContext().getApplicationContext();
        new Thread(() -> {
            JSONObject res = NativeWebSearchHelper.checkConnectivityAndServer(appCtx, url);
            JSObject ret;
            try {
                ret = JSObject.fromJSONObject(res);
            } catch (Exception e) {
                ret = new JSObject();
                ret.put("ok", res.optBoolean("ok", false));
                ret.put("deviceOnline", res.optBoolean("deviceOnline", false));
                ret.put("vpnActive", res.optBoolean("vpnActive", false));
                ret.put("networkType", res.optString("networkType", "unknown"));
                ret.put("serverOk", res.optBoolean("serverOk", false));
                ret.put("aiReady", res.optBoolean("aiReady", false));
                ret.put("httpCode", res.optInt("httpCode", 0));
                ret.put("authRedirect", res.optBoolean("authRedirect", false));
                ret.put("error", res.optString("error", ""));
            }
            final JSObject finalRet = ret;
            mainHandler.post(() -> call.resolve(finalRet));
        }, "RefighoNetCheck").start();
    }

    @PluginMethod
    public void triggerPartnerAlertFeedback(PluginCall call) {
        boolean shouldVibrate = Boolean.TRUE.equals(call.getBoolean("vibrate", true));
        boolean ensureVolume = Boolean.TRUE.equals(call.getBoolean("ensureVolume", true));
        Integer minPctObj = call.getInt("minVolumePercent", 50);
        int minPct = minPctObj != null ? Math.max(10, Math.min(100, minPctObj)) : 50;

        Context ctx = getContext().getApplicationContext();
        JSObject ret = new JSObject();
        boolean vibrated = false;
        boolean volumeAdjusted = false;
        int musicPercent = -1;
        int alarmPercent = -1;

        if (ensureVolume) {
            try {
                AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    int maxMusic = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    if (maxMusic > 0) {
                        int curMusic = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                        int targetMusic = Math.max(1, (int) Math.ceil(maxMusic * (minPct / 100.0)));
                        if (curMusic < targetMusic) {
                            am.setStreamVolume(AudioManager.STREAM_MUSIC, targetMusic, 0);
                            curMusic = targetMusic;
                            volumeAdjusted = true;
                        }
                        musicPercent = (int) Math.round((curMusic * 100.0) / maxMusic);
                    }
                    int maxAlarm = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                    if (maxAlarm > 0) {
                        int curAlarm = am.getStreamVolume(AudioManager.STREAM_ALARM);
                        int targetAlarm = Math.max(1, (int) Math.ceil(maxAlarm * (minPct / 100.0)));
                        if (curAlarm < targetAlarm) {
                            am.setStreamVolume(AudioManager.STREAM_ALARM, targetAlarm, 0);
                            curAlarm = targetAlarm;
                            volumeAdjusted = true;
                        }
                        alarmPercent = (int) Math.round((curAlarm * 100.0) / maxAlarm);
                    }
                }
            } catch (Exception ignored) {
                // DND or system policy may block stream adjustments on some ROMs
            }
        }

        if (shouldVibrate) {
            try {
                long[] pattern = new long[]{0, 300, 140, 300, 140, 480, 160, 300, 140, 480};
                Vibrator vibrator = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) {
                        vibrator = vm.getDefaultVibrator();
                    }
                } else {
                    vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                }
                if (vibrator != null && vibrator.hasVibrator()) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
                    } else {
                        vibrator.vibrate(pattern, -1);
                    }
                    vibrated = true;
                }
            } catch (Exception ignored) {
                // Ignore vibrator unavailability
            }
        }

        ret.put("ok", true);
        ret.put("vibrated", vibrated);
        ret.put("volumeAdjusted", volumeAdjusted);
        ret.put("musicPercent", musicPercent);
        ret.put("alarmPercent", alarmPercent);
        call.resolve(ret);
    }

    private JSObject buildCapsObject() {
        Context ctx = getContext();
        JSObject obj = new JSObject();
        obj.put("isNative", true);
        boolean assistantRoleAvailable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && ctx.getSystemService(Context.ROLE_SERVICE) instanceof RoleManager
                && ((RoleManager) ctx.getSystemService(Context.ROLE_SERVICE)).isRoleAvailable(RoleManager.ROLE_ASSISTANT);
        boolean assistantRoleHeld = isAssistantRoleHeld(ctx);
        obj.put("assistantRoleAvailable", assistantRoleAvailable);
        obj.put("assistantRoleHeld", assistantRoleHeld);
        obj.put("phoneState", ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED);
        // READ_CALL_LOG is used only to receive the incoming caller number in PHONE_STATE broadcasts.
        // No call-history provider query or call-log browsing is implemented.
        obj.put("callLog", assistantRoleHeld
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED);
        obj.put("contacts", ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED);
        obj.put("sms", assistantRoleHeld
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED);
        obj.put("microphone", ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
        obj.put("callPhone", ContextCompat.checkSelfPermission(ctx, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED);
        obj.put("sendSms", assistantRoleHeld
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED);
        obj.put("camera", ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED);

        boolean dndOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            dndOk = nm != null && nm.isNotificationPolicyAccessGranted();
        }
        obj.put("dndPolicy", dndOk);

        boolean listenerOk = false;
        try {
            listenerOk = NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.getPackageName());
        } catch (Exception ignored) {
        }
        obj.put("notificationListener", listenerOk);

        boolean notifOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifOk = ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }
        obj.put("notifications", notifOk);

        boolean batteryOk = false;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
            batteryOk = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }
        obj.put("batteryIgnored", batteryOk);
        obj.put("overlay", Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx));
        obj.put("keepAliveRunning", KeepAliveForegroundService.isRunning);

        boolean exactOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exactOk = am != null && am.canScheduleExactAlarms();
        }
        obj.put("exactAlarm", exactOk);
        obj.put("writeSettings", Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.System.canWrite(ctx));
        return obj;
    }

    private void openMiuiAutostartIfAvailable(Context ctx) {
        try {
            Intent miuiIntent = new Intent();
            miuiIntent.setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"));
            miuiIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(miuiIntent);
        } catch (Exception ignored) {
            // Non-MIUI device or activity restricted; ignore gracefully
        }
    }
}