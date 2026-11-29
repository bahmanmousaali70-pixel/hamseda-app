package com.refigho.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.JavascriptInterface;
import android.speech.tts.TextToSpeech;
import android.speech.SpeechRecognizer;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.os.Bundle;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import java.util.Locale;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.MimeTypeMap;
import java.io.IOException;
import androidx.webkit.WebViewAssetLoader;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.app.NotificationCompat;

// Floating pet loads its Vite-built page and bundled assets from the APK; no localhost server is required.
public class RefighoFloatingPetService extends Service {
    public static final String ACTION_START = "com.refigho.app.FLOATING_PET_START";
    public static final String ACTION_STOP = "com.refigho.app.FLOATING_PET_STOP";
    public static final String ACTION_SETTINGS_CHANGED = "com.refigho.app.FLOATING_PET_SETTINGS_CHANGED";
    private static final String CHANNEL_ID = "refigho_floating_pet";
    private static volatile boolean running = false;

    private WindowManager windowManager;
    private FrameLayout overlay;
    private WebView petWebView;
    private WebViewAssetLoader assetLoader;
    private TextToSpeech floatingTts;
    private boolean floatingTtsReady = false;
    private String pendingSpeech;
    private SpeechRecognizer voiceRecognizer;
    private String firebaseIdToken = "";
    private String assistantApiBase = "https://refigho.ai.studio";
    private String assistantDisplayName = "رفیقو";
    private String userDisplayName = "دوست من";
    private final Handler reminderHandler = new Handler(Looper.getMainLooper());
    private Runnable reminderRunnable;
    private Runnable escalationRunnable;
    private boolean awaitingReply = false;
    private int reminderIntervalMinutes = 15;
    private int escalationSeconds = 45;
    private boolean attentionEnabled = true;
    private boolean voiceEnabled = true;
    private WindowManager.LayoutParams params;
    private float downX, downY;
    private int startX, startY;
    private boolean dragging;
    private int touchSlop;

    public static boolean isRunning() { return running; }

    @Override public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        createChannel();
        floatingTts = new TextToSpeech(getApplicationContext(), status -> {
            if (status == TextToSpeech.SUCCESS && floatingTts != null) {
                int languageResult = floatingTts.setLanguage(new Locale("fa", "IR"));
                floatingTtsReady = languageResult != TextToSpeech.LANG_MISSING_DATA && languageResult != TextToSpeech.LANG_NOT_SUPPORTED;
                if (floatingTtsReady && pendingSpeech != null) {
                    floatingTts.speak(pendingSpeech, TextToSpeech.QUEUE_FLUSH, null, "refigho-floating");
                    pendingSpeech = null;
                }
            }
        });
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_SETTINGS_CHANGED.equals(action)) { loadFloatingSettings(); scheduleNextReminder(); return START_STICKY; }
        if (ACTION_STOP.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startForeground(7318, buildNotification());
        loadFloatingSettings();
        if (!running) showPet();
        scheduleNextReminder();
        return START_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "پت شناور رفیقو", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("اعلان لازم برای اجرای پت شناور");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("پت سه‌بعدی رفیقو فعاله")
                .setContentText("برای جابه‌جایی، رفیقو را بکش؛ برای بستن از داخل برنامه خاموشش کن.")
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void showPet() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && !android.provider.Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }

        overlay = new FrameLayout(this) {
            @Override public boolean onInterceptTouchEvent(MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX();
                        downY = event.getRawY();
                        startX = params.x;
                        startY = params.y;
                        dragging = false;
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        if (!dragging && (Math.abs(event.getRawX() - downX) > touchSlop
                                || Math.abs(event.getRawY() - downY) > touchSlop)) {
                            dragging = true;
                        }
                        return dragging;
                    default:
                        return dragging;
                }
            }

            @Override public boolean onTouchEvent(MotionEvent event) {
                if (event.getActionMasked() == MotionEvent.ACTION_MOVE && dragging) {
                    DisplayMetrics metrics = getResources().getDisplayMetrics();
                    int maxX = Math.max(0, metrics.widthPixels - getWidth());
                    int maxY = Math.max(0, metrics.heightPixels - getHeight());
                    params.x = Math.max(0, Math.min(maxX,
                            startX + Math.round(event.getRawX() - downX)));
                    params.y = Math.max(0, Math.min(maxY,
                            startY + Math.round(event.getRawY() - downY)));
                    try { windowManager.updateViewLayout(overlay, params); }
                    catch (Exception ignored) {}
                    return true;
                }
                if (event.getActionMasked() == MotionEvent.ACTION_UP
                        || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                    dragging = false;
                    return true;
                }
                return true;
            }
        };
        overlay.setBackgroundColor(Color.TRANSPARENT);

        petWebView = new WebView(this);
        petWebView.setBackgroundColor(Color.TRANSPARENT);
        petWebView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        petWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        petWebView.setVerticalScrollBarEnabled(false);
        petWebView.setHorizontalScrollBarEnabled(false);
        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain("appassets.androidplatform.net")
                .setHttpAllowed(false)
                .addPathHandler("/", path -> {
                    if (path == null || path.isEmpty() || path.contains("..") || path.startsWith("/")) {
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                                java.util.Collections.emptyMap(), null);
                    }
                    try {
                        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                                MimeTypeMap.getFileExtensionFromUrl(path));
                        if (mime == null) mime = path.endsWith(".js") ? "application/javascript" : "application/octet-stream";
                        return new WebResourceResponse(mime, null, getAssets().open("public/" + path));
                    } catch (IOException error) {
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                                java.util.Collections.emptyMap(), null);
                    }
                })
                .build();
        petWebView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                return assetLoader.shouldInterceptRequest(android.net.Uri.parse(url));
            }
        });
        petWebView.setWebChromeClient(new WebChromeClient());
        petWebView.addJavascriptInterface(new FloatingPetBridge(), "RefighoFloatingPet");
        petWebView.getSettings().setJavaScriptEnabled(true);
        petWebView.getSettings().setDomStorageEnabled(false);
        petWebView.getSettings().setAllowFileAccess(false);
        petWebView.getSettings().setMediaPlaybackRequiresUserGesture(true);
        overlay.addView(petWebView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        params = new WindowManager.LayoutParams(
                dp(176), dp(214),
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = dp(8);
        params.y = dp(150);

        try {
            windowManager.addView(overlay, params);
            petWebView.loadUrl("https://appassets.androidplatform.net/floating-pet.html");
            running = true;
        } catch (Exception error) {
            destroyOverlay();
            stopSelf();
        }
    }


    private void loadFloatingSettings() {
        android.content.SharedPreferences prefs = getSharedPreferences("refigho_floating_pet", MODE_PRIVATE);
        reminderIntervalMinutes = Math.max(1, Math.min(180, prefs.getInt("interval_minutes", 15)));
        escalationSeconds = Math.max(10, Math.min(180, prefs.getInt("escalation_seconds", 45)));
        attentionEnabled = prefs.getBoolean("attention_enabled", true);
        voiceEnabled = prefs.getBoolean("voice_enabled", true);
        firebaseIdToken = prefs.getString("firebase_id_token", "");
        assistantApiBase = prefs.getString("assistant_api_base", "https://refigho.ai.studio");
        assistantDisplayName = prefs.getString("assistant_display_name", "رفیقو");
        userDisplayName = prefs.getString("user_display_name", "دوست من");
    }

    private void scheduleNextReminder() {
        if (reminderRunnable != null) reminderHandler.removeCallbacks(reminderRunnable);
        if (!attentionEnabled || !running) return;
        reminderRunnable = () -> {
            if (!running || !attentionEnabled) return;
            if (awaitingReply) { scheduleNextReminder(); return; }
            if (petWebView != null) petWebView.post(() -> petWebView.evaluateJavascript(
                    "window.RefighoPetOverlay&&window.RefighoPetOverlay.knock(false)", null));
            awaitingReply = true;
            if (escalationRunnable != null) reminderHandler.removeCallbacks(escalationRunnable);
            escalationRunnable = () -> {
                if (!awaitingReply || !running) return;
                if (petWebView != null) petWebView.post(() -> petWebView.evaluateJavascript(
                        "window.RefighoPetOverlay&&window.RefighoPetOverlay.knock(true)", null));
                speakNative("تق تق! هنوز اینجام. هر وقت فرصت داشتی با هم حرف می‌زنیم.");
            };
            reminderHandler.postDelayed(escalationRunnable, escalationSeconds * 1000L);
            scheduleNextReminder();
        };
        reminderHandler.postDelayed(reminderRunnable, reminderIntervalMinutes * 60_000L);
    }

    private void acknowledgePetInteraction() {
        awaitingReply = false;
        if (escalationRunnable != null) reminderHandler.removeCallbacks(escalationRunnable);
    }

    private void speakNative(String text) {
        if (!voiceEnabled) return;
        if (floatingTtsReady && floatingTts != null) floatingTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "refigho-floating");
        else pendingSpeech = text;
    }


    private void startVoiceConversation() {
        reminderHandler.post(() -> {
            try {
                if (Build.VERSION.SDK_INT >= 34) {
                    startForeground(7318, buildNotification(),
                            android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                                    | android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                } else if (Build.VERSION.SDK_INT >= 30) {
                    startForeground(7318, buildNotification(),
                            android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                } else {
                    startForeground(7318, buildNotification());
                }
            } catch (Exception error) {
                notifyVoiceError("برای فعال‌کردن میکروفون، رفیقو را یک‌بار از داخل برنامه باز کن و دوباره امتحان کن.");
                return;
            }
            if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                notifyVoiceError("اجازه میکروفون هنوز فعال نیست. از تنظیمات برنامه، دسترسی میکروفون را روشن کن.");
                return;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                notifyVoiceError("تشخیص گفتار فارسی روی این گوشی در دسترس نیست.");
                return;
            }
            try {
                if (voiceRecognizer != null) { voiceRecognizer.destroy(); voiceRecognizer = null; }
                voiceRecognizer = SpeechRecognizer.createSpeechRecognizer(getApplicationContext());
                final SpeechRecognizer current = voiceRecognizer;
                current.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) { notifyVoiceState("listening", "گوش می‌کنم..."); }
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() { notifyVoiceState("processing", "دارم فکر می‌کنم..."); }
                    @Override public void onPartialResults(Bundle partialResults) {}
                    @Override public void onEvent(int eventType, Bundle params) {}
                    @Override public void onError(int error) {
                        if (voiceRecognizer == current) { current.destroy(); voiceRecognizer = null; }
                        notifyVoiceError(error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                                ? "صدات رو واضح نشنیدم؛ دوباره روی من بزن."
                                : "ارتباط میکروفون قطع شد؛ دوباره امتحان کن.");
                    }
                    @Override public void onResults(Bundle results) {
                        if (voiceRecognizer == current) { current.destroy(); voiceRecognizer = null; }
                        java.util.ArrayList<String> matches = results == null ? null
                                : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String transcript = matches == null || matches.isEmpty() ? "" : matches.get(0).trim();
                        if (transcript.isEmpty()) { notifyVoiceError("چیزی نشنیدم؛ دوباره بگو."); return; }
                        notifyTranscript(transcript);
                    }
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
                current.startListening(intent);
            } catch (Exception error) {
                notifyVoiceError("شروع شنیدن صدا ممکن نشد. لطفاً دوباره امتحان کن.");
            }
        });
    }

    private void notifyTranscript(String transcript) {
        if (petWebView == null) return;
        String safe = org.json.JSONObject.quote(transcript);
        petWebView.post(() -> petWebView.evaluateJavascript(
                "window.RefighoVoice&&window.RefighoVoice.onTranscript(" + safe + ")", null));
    }

    private void notifyVoiceError(String message) {
        if (petWebView == null) { speakNative(message); return; }
        String safe = org.json.JSONObject.quote(message);
        petWebView.post(() -> petWebView.evaluateJavascript(
                "window.RefighoVoice&&window.RefighoVoice.onError(" + safe + ")", null));
    }

    private void notifyVoiceState(String state, String message) {
        if (petWebView == null) return;
        String a = org.json.JSONObject.quote(state), b = org.json.JSONObject.quote(message);
        petWebView.post(() -> petWebView.evaluateJavascript(
                "window.RefighoVoice&&window.RefighoVoice.onState(" + a + "," + b + ")", null));
    }

    private final class FloatingPetBridge {
        @JavascriptInterface
        public void onInteraction() { acknowledgePetInteraction(); }

        @JavascriptInterface
        public void listen() { startVoiceConversation(); }

        @JavascriptInterface
        public String getAuthContext() {
            org.json.JSONObject value = new org.json.JSONObject();
            try { value.put("token", firebaseIdToken); value.put("apiBase", assistantApiBase); value.put("assistantName", assistantDisplayName); value.put("userName", userDisplayName); } catch (Exception ignored) {}
            return value.toString();
        }

        @JavascriptInterface
        public void speak(String text) {
            if (text == null || text.trim().isEmpty()) return;
            String safeText = text.length() > 350 ? text.substring(0, 350) : text;
            if (!voiceEnabled) return;
            if (floatingTtsReady && floatingTts != null) {
                floatingTts.speak(safeText, TextToSpeech.QUEUE_FLUSH, null, "refigho-floating");
            } else {
                pendingSpeech = safeText;
            }
        }
    }

    private int dp(float value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    private void destroyOverlay() {
        if (petWebView != null) {
            try { petWebView.stopLoading(); petWebView.destroy(); }
            catch (Exception ignored) {}
            petWebView = null;
        }
        if (overlay != null && windowManager != null) {
            try { windowManager.removeView(overlay); }
            catch (Exception ignored) {}
            overlay = null;
        }
    }

    @Override public void onDestroy() {
        running = false;
        if (reminderRunnable != null) reminderHandler.removeCallbacks(reminderRunnable);
        if (escalationRunnable != null) reminderHandler.removeCallbacks(escalationRunnable);
        destroyOverlay();
        if (voiceRecognizer != null) { try { voiceRecognizer.cancel(); voiceRecognizer.destroy(); } catch (Exception ignored) {} voiceRecognizer = null; }
        if (floatingTts != null) {
            floatingTts.stop();
            floatingTts.shutdown();
            floatingTts = null;
            floatingTtsReady = false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
