package com.refigho.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.telephony.TelephonyManager;
import android.util.Base64;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

public class CallAnnouncerService extends Service {
    public static final String CHANNEL_ID = "rmz_call_announcer_channel";
    public static final int NOTIF_ID = 7002;
    public static final int ALERT_NOTIF_ID = 7003;
    public static final String EXTRA_TEXT = "spoken_text";
    public static final String EXTRA_TITLE = "notif_title";
    public static final String EXTRA_IS_MALE = "is_male";
    public static final String EXTRA_VOICE_NAME = "voice_name";
    public static final String EXTRA_REPEAT = "repeat_count";
    public static final String EXTRA_IS_CALL = "is_call";
    public static final String EXTRA_FORCE_OFFLINE = "force_offline";
    public static final String EXTRA_IS_REMINDER = "is_reminder";
    public static final String EXTRA_CANCEL_PROMPT_NOTIF_ID = "cancel_prompt_notif_id";
    public static final String ACTION_STOP_READING = "com.refigho.app.action.STOP_READING";
    public static final int READING_NOTIF_ID = 7004;

    /** PendingIntent for the «استپ» button shown while an SMS/notification is being read. */
    static PendingIntent stopReadingPendingIntent(Context context) {
        Intent stop = new Intent(context, CallAnnouncerService.class);
        stop.setAction(ACTION_STOP_READING);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getService(context, 70041, stop, flags);
    }

    /** Shows/updates the «در حال خواندن» notification with a stop button (direct-playback path). */
    static void showReadingNotification(Context context, String title) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                nm.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "اعلام صوتی تماس و پیام‌ها", NotificationManager.IMPORTANCE_LOW));
            }
            Notification n = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setContentTitle(title != null ? title : "رفیقو در حال خواندن است")
                    .setContentText("برای قطع خواندن، «استپ» را بزنید")
                    .setSmallIcon(R.drawable.ic_stat_rmz)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .setOngoing(true)
                    .addAction(0, "استپ", stopReadingPendingIntent(context))
                    .build();
            nm.notify(READING_NOTIF_ID, n);
        } catch (Exception ignored) {
        }
    }

    static void cancelReadingNotification(Context context) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(READING_NOTIF_ID);
        } catch (Exception ignored) {
        }
    }
    private static final String DEFAULT_API_BASE = "https://tapnfc.ir/refigho-api";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile boolean cancelled = false;
    private volatile int activeSessionId = 0;
    private MediaPlayer activePlayer = null;
    private PowerManager.WakeLock wakeLock = null;
    private AudioManager audioManager = null;
    private AudioFocusRequest focusRequest = null;
    // Previous STREAM_MUSIC volume while a reminder announcement temporarily
    // raises it; -1 = nothing to restore.
    private int reminderVolumeToRestore = -1;

    static String resolveVoiceName(Context context, @Nullable String requestedVoice, boolean fallbackIsMale) {
        if (requestedVoice != null && !requestedVoice.trim().isEmpty()) {
            return requestedVoice.trim();
        }
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String saved = prefs.getString("default_voice_name", fallbackIsMale ? "Charon" : "Kore");
        return (saved != null && !saved.trim().isEmpty())
                ? saved.trim()
                : (fallbackIsMale ? "Charon" : "Kore");
    }

    static boolean isMaleVoice(String voiceName, boolean fallbackIsMale) {
        if ("Charon".equals(voiceName) || "Fenrir".equals(voiceName) || "Puck".equals(voiceName)) return true;
        if ("Kore".equals(voiceName) || "Zephyr".equals(voiceName)) return false;
        return fallbackIsMale;
    }

    static boolean isNetworkConnected(Context context) {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active != null && hasUsableTransport(cm.getNetworkCapabilities(active))) {
                    return true;
                }
                for (Network net : cm.getAllNetworks()) {
                    if (hasUsableTransport(cm.getNetworkCapabilities(net))) {
                        return true;
                    }
                }
                return false;
            }
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean hasUsableTransport(@Nullable NetworkCapabilities caps) {
        return caps != null && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN));
    }

    @Nullable
    static File findCachedAudioStatic(Context context, String text, String voiceName) {
        if (text == null || text.trim().isEmpty() || voiceName == null || voiceName.trim().isEmpty()) {
            return null;
        }
        try {
            File cacheDir = new File(context.getCacheDir(), "rmz_tts_wav");
            String key = "v3_" + sha256Hex(voiceName.trim() + "::" + text.trim());
            File wavFile = new File(cacheDir, key + ".wav");
            if (wavFile.exists() && wavFile.length() > 44) {
                return wavFile;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    public static void announce(Context context, String title, String text, boolean isMale, int repeatCount, boolean isCall) {
        Context appCtx = context.getApplicationContext();
        String resolvedVoice = resolveVoiceName(appCtx, null, isMale);
        boolean resolvedMale = isMaleVoice(resolvedVoice, isMale);
        announce(appCtx, title, text, resolvedVoice, resolvedMale, repeatCount, isCall);
    }

    public static void announce(Context context, String title, String text, String voiceName, boolean isMale, int repeatCount, boolean isCall) {
        announceInternal(context, title, text, voiceName, isMale, repeatCount, isCall, isCall);
    }

    /** Reminder announcement: media volume is raised to about half while speaking, then restored. */
    public static void announceReminder(Context context, String title, String text, String voiceName, boolean isMale) {
        announceInternal(context, title, text, voiceName, isMale, 1, false, false, true);
    }

    /** Announces sensitive SMS content on-device without calling Refigho's remote TTS endpoint. */
    public static void announcePrivate(Context context, String title, String text, String voiceName, boolean isMale, int repeatCount) {
        announceInternal(context, title, text, voiceName, isMale, repeatCount, false, true);
    }

    private static final String DEFERRED_SPEECH_KEY = "deferred_speech_after_call";
    private static final String ASSISTANT_CONVERSATION_UNTIL_KEY = "assistant_conversation_active_until";

    /**
     * True while the user is in a live voice conversation with the assistant
     * (listening, processing or speaking). The web layer refreshes this
     * deadline while the conversation runs; it expires on its own if the app
     * dies, so a stale flag can never hold SMS announcements forever.
     * Incoming SMS/notification speech must never talk over the conversation
     * (Bahman's 2026-12-21 report: the SMS text was read aloud mid-talk and
     * the assistant then sometimes never answered).
     */
    public static boolean isAssistantConversationActive(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        return prefs.getLong(ASSISTANT_CONVERSATION_UNTIL_KEY, 0L) > System.currentTimeMillis();
    }

    /** Marks the assistant conversation active/inactive; ending it flushes deferred announcements. */
    public static void setAssistantConversationActive(Context context, boolean active) {
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putLong(ASSISTANT_CONVERSATION_UNTIL_KEY,
                        active ? System.currentTimeMillis() + 45000L : 0L)
                .apply();
        if (!active) flushDeferredAnnouncements(appCtx);
    }

    private static boolean isPhoneCallActive(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        boolean storedActive = prefs.getBoolean("phone_call_active", false);
        try {
            TelephonyManager tm = (TelephonyManager) context.getSystemService(Context.TELEPHONY_SERVICE);
            if (tm != null) {
                int callState = tm.getCallState();
                boolean actuallyActive = callState != TelephonyManager.CALL_STATE_IDLE;
                // PHONE_STATE broadcasts can occasionally be missed by OEM battery managers.
                // Treat the live telephony state as authoritative so a stale flag cannot
                // silently hold a user-requested SMS read in the deferred queue forever.
                if (!actuallyActive && storedActive) {
                    prefs.edit().putBoolean("phone_call_active", false).apply();
                }
                return actuallyActive;
            }
        } catch (SecurityException ignored) {
            // Fall back to the last broadcast state when Android withholds call-state access.
        } catch (Exception ignored) {
        }
        return storedActive;
    }

    private static synchronized void deferSpeechUntilCallEnds(Context context, String title, String text) {
        if (text == null || text.trim().isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        JSONArray queue;
        try {
            queue = new JSONArray(prefs.getString(DEFERRED_SPEECH_KEY, "[]"));
        } catch (Exception ignored) {
            queue = new JSONArray();
        }
        // Bound storage so a long call or repeated notifications cannot grow the queue indefinitely.
        if (queue.length() >= 20) return;
        JSONObject item = new JSONObject();
        try {
            item.put("title", title != null ? title : "اعلام رفیقو");
            item.put("text", text.trim());
            queue.put(item);
            prefs.edit().putString(DEFERRED_SPEECH_KEY, queue.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private static final Handler DEFERRED_FLUSH_HANDLER = new Handler(Looper.getMainLooper());
    private static Runnable deferredFlushCheck = null;

    /**
     * Safety net: even if the web layer dies mid-conversation and never
     * reports the conversation over, deferred announcements are re-checked
     * after the conversation deadline expires and then read.
     */
    private static synchronized void scheduleDeferredFlushCheck(Context context) {
        final Context appCtx = context.getApplicationContext();
        if (deferredFlushCheck != null) {
            DEFERRED_FLUSH_HANDLER.removeCallbacks(deferredFlushCheck);
        }
        deferredFlushCheck = () -> flushDeferredAnnouncements(appCtx);
        DEFERRED_FLUSH_HANDLER.postDelayed(deferredFlushCheck, 46000L);
    }

    /** Plays deferred announcements only after the phone call has fully ended. */
    public static void flushDeferredAnnouncements(Context context) {
        final Context appCtx = context.getApplicationContext();
        final StringBuilder combined = new StringBuilder();
        synchronized (CallAnnouncerService.class) {
            SharedPreferences prefs = appCtx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
            String raw = prefs.getString(DEFERRED_SPEECH_KEY, "[]");
            prefs.edit().remove(DEFERRED_SPEECH_KEY).apply();
            try {
                JSONArray queue = new JSONArray(raw);
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject item = queue.optJSONObject(i);
                    if (item == null) continue;
                    String spoken = item.optString("text", "").trim();
                    if (spoken.isEmpty()) continue;
                    if (combined.length() > 0) combined.append(". ");
                    combined.append(spoken);
                }
            } catch (Exception ignored) {
            }
        }
        if (combined.length() == 0) return;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (!isPhoneCallActive(appCtx) && !isAssistantConversationActive(appCtx)) {
                // Deferred messages may contain private SMS content: always use the on-device speech path.
                announcePrivate(appCtx, "اعلام‌های در انتظار", combined.toString(), null, false, 1);
            } else {
                deferSpeechUntilCallEnds(appCtx, "اعلام‌های در انتظار", combined.toString());
                scheduleDeferredFlushCheck(appCtx);
            }
        }, 1200L);
    }

    private static void announceInternal(Context context, String title, String text, String voiceName, boolean isMale, int repeatCount, boolean isCall, boolean forceOffline) {
        announceInternal(context, title, text, voiceName, isMale, repeatCount, isCall, forceOffline, false);
    }

    private static void announceInternal(Context context, String title, String text, String voiceName, boolean isMale, int repeatCount, boolean isCall, boolean forceOffline, boolean isReminder) {
        final Context appCtx = context.getApplicationContext();
        if (isPhoneCallActive(appCtx) || (!isCall && isAssistantConversationActive(appCtx))) {
            // Never speak over an active phone conversation or a live voice
            // conversation with the assistant. Caller announcements are
            // dropped once answered; SMS and other non-call announcements
            // are queued and read only after the conversation ends.
            if (!isCall) {
                deferSpeechUntilCallEnds(appCtx, title, text);
                scheduleDeferredFlushCheck(appCtx);
            }
            return;
        }
        final String resolvedVoice = resolveVoiceName(appCtx, voiceName, isMale);
        final boolean resolvedMale = isMaleVoice(resolvedVoice, isMale);
        final int safeRepeat = Math.max(1, Math.min(2, repeatCount));
        Intent intent = new Intent(appCtx, CallAnnouncerService.class);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_TEXT, text);
        intent.putExtra(EXTRA_IS_MALE, resolvedMale);
        intent.putExtra(EXTRA_VOICE_NAME, resolvedVoice);
        intent.putExtra(EXTRA_REPEAT, safeRepeat);
        intent.putExtra(EXTRA_IS_CALL, isCall);
        intent.putExtra(EXTRA_FORCE_OFFLINE, forceOffline);
        intent.putExtra(EXTRA_IS_REMINDER, isReminder);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appCtx.startForegroundService(intent);
                return;
            }
            appCtx.startService(intent);
        } catch (Throwable t) {
            // If Android blocks the foreground service, use the same local-only mode in the worker fallback.
            playDirectFromBackground(appCtx, title, text, resolvedVoice, resolvedMale, safeRepeat, isCall, forceOffline);
        }
    }

    private static volatile MediaPlayer activeDirectPlayer = null;
    private static final AtomicLong GLOBAL_PLAY_GEN = new AtomicLong(0);

    private static void stopDirectPlayerOnly() {
        if (activeDirectPlayer != null) {
            try {
                if (activeDirectPlayer.isPlaying()) activeDirectPlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                activeDirectPlayer.release();
            } catch (Exception ignored) {
            }
            activeDirectPlayer = null;
        }
    }

    public static void stopActive(Context context) {
        GLOBAL_PLAY_GEN.incrementAndGet();
        cancelReadingNotification(context);
        stopDirectPlayerOnly();
        OfflinePersianTts.stop();
        BilingualSpeechHelper.stopActiveTts();
        try {
            context.stopService(new Intent(context, CallAnnouncerService.class));
        } catch (Exception ignored) {
        }
    }

    private static boolean isRiffWav(byte[] data) {
        return data != null
                && data.length > 44
                && data[0] == 'R'
                && data[1] == 'I'
                && data[2] == 'F'
                && data[3] == 'F';
    }

    public static boolean saveWavToCache(Context context, String text, String voiceName, byte[] audioBytes) {
        if (text == null || text.trim().isEmpty() || !isRiffWav(audioBytes)) {
            return false;
        }
        try {
            File cacheDir = new File(context.getCacheDir(), "rmz_tts_wav");
            if (!cacheDir.exists()) {
                cacheDir.mkdirs();
            }
            String key = "v3_" + sha256Hex(voiceName + "::" + text.trim());
            File cachedFile = new File(cacheDir, key + ".wav");
            try (FileOutputStream fos = new FileOutputStream(cachedFile)) {
                fos.write(audioBytes);
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void playDirectFromBackground(
            Context appCtx,
            String title,
            String rawText,
            String voiceName,
            boolean isMale,
            int repeatCount,
            boolean isCall,
            boolean forceOffline
    ) {
        final String text = rawText != null ? rawText.trim() : "";
        if (text.isEmpty()) return;

        final long myGen = GLOBAL_PLAY_GEN.incrementAndGet();
        stopDirectPlayerOnly();
        BilingualSpeechHelper.stopActiveTts();
        showReadingNotification(appCtx, title);

        new Thread(() -> {
            PowerManager.WakeLock localLock = null;
            try {
                PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    localLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RoozhayeManOZari::DirectBgLock");
                    localLock.setReferenceCounted(false);
                    localLock.acquire(25000L);
                }
                Thread.sleep(isCall ? 220L : 100L);
                if (myGen != GLOBAL_PLAY_GEN.get()) return;

                SharedPreferences prefs = appCtx.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
                boolean preferOffline = forceOffline || prefs.getBoolean("prefer_offline_speech", false);
                String offlineEngine = prefs.getString("preferred_offline_engine", "ava_gyro");
                float speechRate = prefs.getFloat("speech_rate", 1.0f);

                File audioFile = null;
                if (!preferOffline) {
                    audioFile = findCachedAudioStatic(appCtx, text, voiceName);
                    if (audioFile == null && isNetworkConnected(appCtx)) {
                        audioFile = fetchOrGetCachedAudioStatic(appCtx, text, voiceName);
                    }
                } else if ("pocket_farsi".equals(offlineEngine)) {
                    audioFile = findCachedAudioStatic(appCtx, text, "pocket_farsi");
                }

                if (myGen != GLOBAL_PLAY_GEN.get()) return;
                if (audioFile == null && "pocket_farsi".equals(offlineEngine) && !preferOffline) {
                    audioFile = findCachedAudioStatic(appCtx, text, "pocket_farsi");
                }
                if (audioFile != null && audioFile.exists() && audioFile.length() > 44) {
                    final MediaPlayer mp = new MediaPlayer();
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build();
                    mp.setAudioAttributes(attrs);
                    mp.setDataSource(audioFile.getAbsolutePath());
                    mp.prepare();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Math.abs(speechRate - 1.0f) > 0.02f) {
                        try {
                            PlaybackParams pp = new PlaybackParams();
                            pp.setSpeed(Math.max(0.7f, Math.min(1.4f, speechRate)));
                            mp.setPlaybackParams(pp);
                        } catch (Exception ignored) {
                        }
                    }
                    if (myGen != GLOBAL_PLAY_GEN.get()) {
                        try {
                            mp.release();
                        } catch (Exception ignored) {
                        }
                        return;
                    }
                    stopDirectPlayerOnly();
                    BilingualSpeechHelper.stopActiveTts();
                    activeDirectPlayer = mp;
                    final PowerManager.WakeLock lockToRelease = localLock;
                    final int[] remaining = {Math.max(1, Math.min(2, repeatCount))};
                    mp.setOnCompletionListener(player -> {
                        remaining[0]--;
                        if (remaining[0] > 0 && myGen == GLOBAL_PLAY_GEN.get()) {
                            try {
                                player.seekTo(0);
                                player.start();
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                        if (activeDirectPlayer == player) activeDirectPlayer = null;
                        cancelReadingNotification(appCtx);
                        try {
                            player.release();
                        } catch (Exception ignored) {
                        }
                        try {
                            if (lockToRelease != null && lockToRelease.isHeld()) lockToRelease.release();
                        } catch (Exception ignored) {
                        }
                    });
                    mp.setOnErrorListener((player, what, extra) -> {
                        if (activeDirectPlayer == player) activeDirectPlayer = null;
                        try {
                            player.release();
                        } catch (Exception ignored) {
                        }
                        try {
                            if (lockToRelease != null && lockToRelease.isHeld()) lockToRelease.release();
                        } catch (Exception ignored) {
                        }
                        postDirectFallbackNotification(appCtx, title, text);
                        return true;
                    });
                    mp.start();
                    localLock = null; // released on completion
                    return;
                }
                if (myGen == GLOBAL_PLAY_GEN.get()) {
                    String spoken = repeatCount == 2 ? (text + " . " + text) : text;
                    String targetOfflineId = "pocket_farsi".equals(offlineEngine) ? null : offlineEngine;
                    OfflinePersianTts.SpeakResult neuralRes =
                            OfflinePersianTts.speakWithEngine(appCtx, targetOfflineId, spoken, speechRate, null);
                    if (neuralRes.getOk()) {
                        return;
                    }
                }
            } catch (Throwable ignored) {
            } finally {
                try {
                    if (localLock != null && localLock.isHeld()) localLock.release();
                } catch (Exception ignored) {
                }
            }
            if (myGen != GLOBAL_PLAY_GEN.get()) return;
            new Handler(Looper.getMainLooper()).post(() -> {
                if (myGen != GLOBAL_PLAY_GEN.get()) return;
                String spoken = repeatCount == 2 ? (text + " . " + text) : text;
                BilingualSpeechHelper.speak(appCtx, spoken, isMale, 1.0f, false, success -> {
                    if (!success && myGen == GLOBAL_PLAY_GEN.get()) {
                        postDirectFallbackNotification(appCtx, title, text);
                    }
                });
            });
        }).start();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "اعلام صوتی تماس و پیام‌ها",
                    NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            int cancelNotifId = intent.getIntExtra(EXTRA_CANCEL_PROMPT_NOTIF_ID, 0);
            if (cancelNotifId > 0) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(cancelNotifId);
                } catch (Exception ignored) {
                }
            }
        }
        String action = intent != null ? intent.getAction() : null;
        if (CallProxyController.ACTION_SPEAK_NOW.equals(action)) {
            CallProxyController.speakNow(this);
            stopSelfSafely();
            return START_NOT_STICKY;
        }
        if (ACTION_STOP_READING.equals(action)) {
            // User pressed «استپ»: cut TTS/playback immediately, whatever engine is speaking.
            cancelled = true;
            activeSessionId++;
            GLOBAL_PLAY_GEN.incrementAndGet();
            handler.removeCallbacksAndMessages(null);
            stopActivePlayer();
            stopDirectPlayerOnly();
            OfflinePersianTts.stop();
            BilingualSpeechHelper.stopActiveTts();
            abandonAudioFocus();
            cancelReadingNotification(this);
            stopSelfSafely();
            return START_NOT_STICKY;
        }
        if (CallProxyController.ACTION_DISMISS.equals(action)) {
            CallProxyController.onCallEnded(this);
            stopSelfSafely();
            return START_NOT_STICKY;
        }

        final int sessionId = ++activeSessionId;
        final long myGen = GLOBAL_PLAY_GEN.incrementAndGet();
        cancelled = false;
        stopActivePlayer();
        stopDirectPlayerOnly();
        BilingualSpeechHelper.stopActiveTts();
        abandonAudioFocus();
        handler.removeCallbacksAndMessages(null);

        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : "اعلام صوتی";
        String rawText = intent != null ? intent.getStringExtra(EXTRA_TEXT) : "";
        String text = rawText != null ? rawText.trim() : "";
        boolean extraIsMale = intent != null && intent.getBooleanExtra(EXTRA_IS_MALE, false);
        String extraVoice = intent != null ? intent.getStringExtra(EXTRA_VOICE_NAME) : null;
        int repeat = intent != null ? Math.max(1, Math.min(2, intent.getIntExtra(EXTRA_REPEAT, 1))) : 1;
        boolean isCall = intent != null && intent.getBooleanExtra(EXTRA_IS_CALL, false);
        boolean forceOffline = isCall || (intent != null && intent.getBooleanExtra(EXTRA_FORCE_OFFLINE, false));

        // SMS announcements use the private local-only path. Never expose their body
        // in the foreground-service notification while audio is being prepared or played.
        boolean privateAnnouncement = forceOffline && !isCall;
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(privateAnnouncement ? "رفیقو در حال خواندن پیامک" : (title != null ? title : "رفیقو"))
                .setContentText(privateAnnouncement ? "محتوای پیام خصوصی نمایش داده نمی‌شود" : text)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setOngoing(true)
                .addAction(0, "استپ", stopReadingPendingIntent(this))
                .build();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notification);
            }
        } catch (Throwable ignored) {
            // Continue safely even if OS prevents FGS elevation in restricted background state
        }

        if (text.isEmpty()) {
            stopSelfSafely();
            return START_NOT_STICKY;
        }

        acquireWakeLock();
        if (intent != null && intent.getBooleanExtra(EXTRA_IS_REMINDER, false)) {
            boostReminderVolume();
        }

        final String voiceName = resolveVoiceName(this, extraVoice, extraIsMale);
        final boolean isMale = isMaleVoice(voiceName, extraIsMale);

        handler.postDelayed(() -> {
            if (cancelled || sessionId != activeSessionId || myGen != GLOBAL_PLAY_GEN.get()) return;
            new Thread(() -> playOnlineOrFallback(sessionId, myGen, title, text, voiceName, isMale, repeat, isCall, forceOffline)).start();
        }, isCall ? 250 : 120);

        // Safety stop after 55s
        handler.postDelayed(() -> {
            if (sessionId == activeSessionId) {
                stopSelfSafely();
            }
        }, 55000);
        return START_NOT_STICKY;
    }

    private void playOnlineOrFallback(int sessionId, long myGen, String title, String singleText, String voiceName, boolean isMale, int repeat, boolean isCall, boolean forceOffline) {
        if (cancelled || sessionId != activeSessionId || myGen != GLOBAL_PLAY_GEN.get()) return;

        SharedPreferences prefs = getSharedPreferences("rmz_native_prefs", MODE_PRIVATE);
        boolean preferOffline = forceOffline || prefs.getBoolean("prefer_offline_speech", false);
        String offlineEngine = prefs.getString("preferred_offline_engine", "ava_gyro");
        float speechRate = prefs.getFloat("speech_rate", 1.0f);

        File wavFile = null;
        if (!preferOffline) {
            wavFile = findCachedAudioStatic(this, singleText, voiceName);
            if (wavFile == null && isNetworkConnected(this)) {
                wavFile = fetchOrGetCachedWav(singleText, voiceName);
            }
        } else if ("pocket_farsi".equals(offlineEngine)) {
            wavFile = findCachedAudioStatic(this, singleText, "pocket_farsi");
        }
        if (cancelled || sessionId != activeSessionId || myGen != GLOBAL_PLAY_GEN.get()) return;

        if (wavFile == null && "pocket_farsi".equals(offlineEngine) && !preferOffline) {
            wavFile = findCachedAudioStatic(this, singleText, "pocket_farsi");
        }

        if (wavFile != null && wavFile.exists() && wavFile.length() > 44) {
            final File playTarget = wavFile;
            handler.post(() -> {
                if (cancelled || sessionId != activeSessionId || myGen != GLOBAL_PLAY_GEN.get()) return;
                if (!playWavFile(sessionId, playTarget, repeat)) {
                    if (myGen == GLOBAL_PLAY_GEN.get()) {
                        new Thread(() -> tryNeuralThenBilingualFallback(sessionId, myGen, title, singleText, isMale, repeat, isCall, offlineEngine, speechRate)).start();
                    }
                }
            });
            return;
        }

        tryNeuralThenBilingualFallback(sessionId, myGen, title, singleText, isMale, repeat, isCall, offlineEngine, speechRate);
    }

    private void tryNeuralThenBilingualFallback(int sessionId, long myGen, String title, String singleText, boolean isMale, int repeat, boolean isCall, String offlineEngine, float speechRate) {
        if (cancelled || sessionId != activeSessionId || myGen != GLOBAL_PLAY_GEN.get()) return;
        String spoken = repeat == 2 ? (singleText + " . " + singleText) : singleText;
        String targetEngine = "pocket_farsi".equals(offlineEngine) ? null : offlineEngine;
        OfflinePersianTts.SpeakResult res = OfflinePersianTts.speakWithEngine(this, targetEngine, spoken, speechRate, null);
        if (res.getOk()) {
            handler.post(() -> {
                if (sessionId == activeSessionId) {
                    stopSelfSafely();
                }
            });
            return;
        }
        handler.post(() -> {
            if (!cancelled && sessionId == activeSessionId && myGen == GLOBAL_PLAY_GEN.get()) {
                fallbackOfflineSpeak(sessionId, title, singleText, isMale, repeat, isCall);
            }
        });
    }

    private void fallbackOfflineSpeak(int sessionId, String title, String singleText, boolean isMale, int repeat, boolean isCall) {
        String spoken = repeat == 2 ? (singleText + " . " + singleText) : singleText;
        BilingualSpeechHelper.speak(this, spoken, isMale, 1.0f, false, success -> {
            if (!success && sessionId == activeSessionId) {
                postDirectFallbackNotification(this, title != null ? title : "رفیقو", singleText);
            }
            if (sessionId == activeSessionId) {
                stopSelfSafely();
            }
        });
    }

    private boolean playWavFile(int sessionId, File wavFile, int remainingPlays) {
        try {
            stopActivePlayer();
            requestTransientAudioFocus();

            MediaPlayer mp = new MediaPlayer();
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(wavFile.getAbsolutePath());
            mp.setOnCompletionListener(player -> {
                stopActivePlayer();
                if (cancelled || sessionId != activeSessionId) {
                    abandonAudioFocus();
                    return;
                }
                if (remainingPlays > 1) {
                    handler.postDelayed(() -> {
                        if (!cancelled && sessionId == activeSessionId) {
                            if (!playWavFile(sessionId, wavFile, remainingPlays - 1)) {
                                abandonAudioFocus();
                                stopSelfSafely();
                            }
                        }
                    }, 350);
                } else {
                    abandonAudioFocus();
                    stopSelfSafely();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                stopActivePlayer();
                abandonAudioFocus();
                if (sessionId == activeSessionId) {
                    stopSelfSafely();
                }
                return true;
            });
            mp.prepare();
            if (cancelled || sessionId != activeSessionId) {
                mp.release();
                abandonAudioFocus();
                return false;
            }
            activePlayer = mp;
            mp.start();
            return true;
        } catch (Exception ignored) {
            stopActivePlayer();
            abandonAudioFocus();
            return false;
        }
    }

    static boolean playAudioFileBlocking(Context context, File audioFile, float rate) {
        if (audioFile == null || !audioFile.exists() || audioFile.length() <= 44) {
            return false;
        }
        final long myGen = GLOBAL_PLAY_GEN.incrementAndGet();
        stopDirectPlayerOnly();
        MediaPlayer mp = null;
        try {
            mp = new MediaPlayer();
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(audioFile.getAbsolutePath());
            mp.prepare();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Math.abs(rate - 1.0f) > 0.02f) {
                try {
                    PlaybackParams pp = new PlaybackParams();
                    pp.setSpeed(Math.max(0.7f, Math.min(1.4f, rate)));
                    mp.setPlaybackParams(pp);
                } catch (Exception ignored) {
                }
            }
            if (myGen != GLOBAL_PLAY_GEN.get()) {
                mp.release();
                return false;
            }
            activeDirectPlayer = mp;
            final CountDownLatch latch = new CountDownLatch(1);
            final AtomicBoolean ok = new AtomicBoolean(false);
            mp.setOnCompletionListener(player -> {
                ok.set(true);
                latch.countDown();
            });
            mp.setOnErrorListener((player, what, extra) -> {
                latch.countDown();
                return true;
            });
            mp.start();
            latch.await(12, TimeUnit.SECONDS);
            return ok.get();
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (mp != null) {
                if (activeDirectPlayer == mp) activeDirectPlayer = null;
                try {
                    if (mp.isPlaying()) mp.stop();
                } catch (Exception ignored) {
                }
                try {
                    mp.release();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private File fetchOrGetCachedWav(String text, String voiceName) {
        return fetchOrGetCachedAudioStatic(this, text, voiceName);
    }

    static File fetchOrGetCachedAudioStatic(Context context, String text, String voiceName) {
        try {
            File cacheDir = new File(context.getCacheDir(), "rmz_tts_wav");
            if (!cacheDir.exists()) {
                cacheDir.mkdirs();
            }
            String key = "v3_" + sha256Hex(voiceName + "::" + text.trim());
            File wavFile = new File(cacheDir, key + ".wav");
            if (wavFile.exists() && wavFile.length() > 44) {
                return wavFile;
            }

            SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", MODE_PRIVATE);
            String baseUrl = prefs.getString("server_base_url", DEFAULT_API_BASE);
            String normalizedBase = baseUrl != null ? baseUrl.trim().replaceAll("/+$", "") : "";
            if (normalizedBase.isEmpty()
                    || "https://refigho.ai.studio".equals(normalizedBase)
                    || "https://hamseda-app.ai.studio".equals(normalizedBase)
                    || "https://roozhaye-manozari-7.ai.studio".equals(normalizedBase)
                    || "https://hamseda-voice-suite.ai.studio".equals(normalizedBase)
                    || "https://ais-pre-5dqrp6vmbjkluesjlbth6l-737153117526.europe-west2.run.app".equals(normalizedBase)
                    || "https://ais-dev-5dqrp6vmbjkluesjlbth6l-737153117526.europe-west2.run.app".equals(normalizedBase)) {
                baseUrl = DEFAULT_API_BASE;
            } else {
                baseUrl = normalizedBase;
            }

            URL url = new URL(baseUrl + "/api/tts");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(16000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

            JSONObject body = new JSONObject();
            String safeText = text.length() > 1200 ? text.substring(0, 1200) : text;
            body.put("text", safeText);
            body.put("voiceName", voiceName);
            body.put("style", "Clear fluent Tehran Persian and crisp English pronunciation announcer.");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() != 200) {
                conn.disconnect();
                return null;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            conn.disconnect();

            JSONObject resp = new JSONObject(sb.toString());
            if (resp.optBoolean("fallbackOffline", false)) {
                return null;
            }
            String audioB64 = resp.optString("audioBase64", "");
            if (audioB64.isEmpty()) {
                return null;
            }

            byte[] audioBytes = Base64.decode(audioB64, Base64.DEFAULT);
            if (audioBytes.length <= 44) {
                return null;
            }
            String provider = resp.optString("provider", "");
            boolean isStudioWav = "gemini".equals(provider) && isRiffWav(audioBytes);
            File targetFile = isStudioWav
                    ? wavFile
                    : new File(cacheDir, "tmp_" + key + ".mp3");
            try (FileOutputStream fos = new FileOutputStream(targetFile)) {
                fos.write(audioBytes);
            }
            return targetFile;
        } catch (Exception ignored) {
            return null;
        }
    }

    private void requestTransientAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setAcceptsDelayedFocusGain(false)
                        .build();
                audioManager.requestAudioFocus(focusRequest);
            } else {
                audioManager.requestAudioFocus(
                        null,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                );
            }
        } catch (Exception ignored) {
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
                focusRequest = null;
            }
        } catch (Exception ignored) {
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RoozhayeManOZari::AnnouncerWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(30000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * هنگام اعلام یادآور: اگر صدای مدیا کمتر از حدود نصف است، موقتاً تا
     * حدود ۵۰٪ بالا می‌رود و بعد از اعلام به مقدار قبلی برمی‌گردد.
     * حالت بی‌صدا/لرزش گوشی محترم شمرده می‌شود و در تنظیمات قابل خاموش‌کردن است.
     */
    private void boostReminderVolume() {
        try {
            SharedPreferences prefs = getSharedPreferences("rmz_native_prefs", MODE_PRIVATE);
            if (!prefs.getBoolean("reminder_volume_boost_enabled", true)) return;
            if (audioManager == null) audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager == null) return;
            if (audioManager.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return;
            int current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            int target = Math.max(1, (int) Math.ceil(max * 0.5));
            if (current < target) {
                reminderVolumeToRestore = current;
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            }
        } catch (Throwable ignored) {
            reminderVolumeToRestore = -1;
        }
    }

    private void restoreReminderVolume() {
        if (reminderVolumeToRestore < 0) return;
        try {
            if (audioManager == null) audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                // Only restore if the volume is still where we left it; a
                // manual change during the announcement wins.
                int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                int target = Math.max(1, (int) Math.ceil(max * 0.5));
                if (audioManager.getStreamVolume(AudioManager.STREAM_MUSIC) == target) {
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, reminderVolumeToRestore, 0);
                }
            }
        } catch (Throwable ignored) {
        }
        reminderVolumeToRestore = -1;
    }

    private void stopSelfSafely() {
        restoreReminderVolume();
        abandonAudioFocus();
        releaseWakeLock();
        stopSelf();
    }

    private static void postDirectFallbackNotification(Context context, String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID,
                        "اعلام صوتی تماس و پیام‌ها",
                        NotificationManager.IMPORTANCE_HIGH
                );
                nm.createNotificationChannel(ch);
            }
            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(
                    context,
                    7003,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            Notification notif = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_rmz)
                    .setContentTitle(title != null ? title : "رفیقو")
                     .setContentText("خواندن صوتی انجام نشد؛ موتور گفتار فارسی را در تنظیمات بررسی کن.")
                    .setStyle(new NotificationCompat.BigTextStyle().bigText("محتوای پیام خصوصی در اعلان نمایش داده نمی‌شود."))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .build();
            nm.notify(ALERT_NOTIF_ID, notif);
        } catch (Exception ignored) {
        }
    }

    private static String sha256Hex(String input) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (int i = 0; i < Math.min(16, digest.length); i++) {
            hex.append(String.format("%02x", digest[i]));
        }
        return hex.toString();
    }

    private void stopActivePlayer() {
        if (activePlayer != null) {
            try {
                if (activePlayer.isPlaying()) activePlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                activePlayer.release();
            } catch (Exception ignored) {
            }
            activePlayer = null;
        }
    }

    @Override
    public void onDestroy() {
        cancelled = true;
        activeSessionId++;
        handler.removeCallbacksAndMessages(null);
        stopActivePlayer();
        abandonAudioFocus();
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
