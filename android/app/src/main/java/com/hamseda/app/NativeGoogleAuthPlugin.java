package com.refigho.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {
    private static final String DEFAULT_API_BASE_URL = "https://tapnfc.ir/refigho-api/api-proxy";
    private static final String CALLBACK_SCHEME = "com.refigho.app";
    private static final String CALLBACK_HOST = "auth-callback";
    private static final String PREFS_NAME = "refigho_oauth_pending";
    private static final String KEY_CODE_VERIFIER = "code_verifier";
    private static final String KEY_APP_STATE = "app_state";
    private static final String KEY_API_BASE_URL = "api_base_url";
    private static final String KEY_EXPIRES_AT = "expires_at";
    private static final long PENDING_TTL_MS = 5 * 60 * 1000L;
    private static final long RESUME_CANCEL_GRACE_MS = 750L;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final ExecutorService NETWORK_EXECUTOR = Executors.newSingleThreadExecutor();

    private static volatile String recoveredIdToken = null;
    private static volatile long recoveredExpiresAt = 0L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object stateLock = new Object();
    private PluginCall pendingCall = null;
    private String pendingCodeVerifier = null;
    private String pendingAppState = null;
    private String pendingApiBaseUrl = null;
    private boolean exchangeInFlight = false;
    private Runnable pendingCancelRunnable = null;

    private static final class PendingSession {
        final String codeVerifier;
        final String appState;
        final String apiBaseUrl;

        PendingSession(String codeVerifier, String appState, String apiBaseUrl) {
            this.codeVerifier = codeVerifier;
            this.appState = appState;
            this.apiBaseUrl = apiBaseUrl;
        }
    }

    @Override
    public void load() {
        super.load();
        Activity activity = getActivity();
        if (activity != null && activity.getIntent() != null) {
            processAuthCallbackIntent(activity.getIntent());
        }
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String baseUrl = sanitizeApiBaseUrl(call.getString("apiBaseUrl", DEFAULT_API_BASE_URL));
        if (baseUrl == null) {
            call.reject("آدرس سرور احراز هویت گوگل معتبر نیست.");
            return;
        }

        String codeVerifier = generateRandomBase64Url(32);
        String appState = generateRandomBase64Url(24);
        String codeChallenge;
        try {
            codeChallenge = sha256Base64Url(codeVerifier);
        } catch (Exception e) {
            call.reject("خطا در آماده‌سازی کلید امنیتی ورود.");
            return;
        }

        PluginCall previousCall;
        synchronized (stateLock) {
            cancelResumeTimeoutLocked();
            previousCall = pendingCall;
            if (previousCall != null && getBridge() != null) {
                getBridge().releaseCall(previousCall);
            }
            pendingCall = call;
            pendingCodeVerifier = codeVerifier;
            pendingAppState = appState;
            pendingApiBaseUrl = baseUrl;
            exchangeInFlight = false;
            recoveredIdToken = null;
            recoveredExpiresAt = 0L;
        }

        if (previousCall != null) {
            previousCall.reject("درخواست ورود جدید جایگزین شد.");
        }

        if (getBridge() != null) {
            getBridge().saveCall(call);
        }
        persistPendingSession(codeVerifier, appState, baseUrl);

        Uri launchUri = Uri.parse(baseUrl + "/api/auth/google/launch")
            .buildUpon()
            .appendQueryParameter("code_challenge", codeChallenge)
            .appendQueryParameter("app_state", appState)
            .build();

        Activity activity = getActivity();
        if (activity == null) {
            clearPendingState();
            call.reject("پنجره برنامه برای شروع ورود در دسترس نیست.");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .build();
                customTabsIntent.launchUrl(activity, launchUri);
            } catch (ActivityNotFoundException noCustomTabs) {
                try {
                    Intent browserIntent = new Intent(Intent.ACTION_VIEW, launchUri);
                    browserIntent.addCategory(Intent.CATEGORY_BROWSABLE);
                    activity.startActivity(browserIntent);
                } catch (Exception fallbackErr) {
                    failPendingCall("مرورگری برای ورود امن گوگل روی دستگاه یافت نشد.");
                }
            } catch (Exception e) {
                failPendingCall("باز کردن صفحه ورود گوگل ناموفق بود: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void consumePendingResult(PluginCall call) {
        String token = null;
        boolean attachToInFlightRecovery = false;
        long now = System.currentTimeMillis();
        synchronized (stateLock) {
            if (recoveredIdToken != null && now <= recoveredExpiresAt) {
                token = recoveredIdToken;
                recoveredIdToken = null;
                recoveredExpiresAt = 0L;
            } else if (pendingCall == null && exchangeInFlight) {
                pendingCall = call;
                attachToInFlightRecovery = true;
            }
        }
        if (attachToInFlightRecovery) {
            if (getBridge() != null) {
                getBridge().saveCall(call);
            }
            return;
        }
        JSObject result = new JSObject();
        if (token != null && !token.trim().isEmpty()) {
            result.put("idToken", token);
        }
        call.resolve(result);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        processAuthCallbackIntent(intent);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        synchronized (stateLock) {
            if (pendingCall == null || exchangeInFlight) {
                return;
            }
            cancelResumeTimeoutLocked();
            pendingCancelRunnable = () -> {
                synchronized (stateLock) {
                    if (pendingCall == null || exchangeInFlight) {
                        return;
                    }
                }
                failPendingCall("پنجره ورود گوگل بسته شد؛ دوباره تلاش کنید.");
            };
            mainHandler.postDelayed(pendingCancelRunnable, RESUME_CANCEL_GRACE_MS);
        }
    }

    private void processAuthCallbackIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null
                || !CALLBACK_SCHEME.equalsIgnoreCase(data.getScheme())
                || !CALLBACK_HOST.equalsIgnoreCase(data.getHost())) {
            return;
        }
        // Prevent duplicate processing on activity resume or configuration changes.
        intent.setData(null);

        PendingSession session;
        synchronized (stateLock) {
            cancelResumeTimeoutLocked();
            session = loadPendingSessionLocked();
            if (session == null) {
                clearPrefs();
                if (pendingCall != null) {
                    failPendingCall("نشست ورود گوگل منقضی شده است؛ لطفاً دوباره تلاش کنید.");
                }
                return;
            }
            exchangeInFlight = true;
            clearPrefs();
        }

        String returnedState = data.getQueryParameter("state");
        String returnedError = data.getQueryParameter("error");
        String ticket = data.getQueryParameter("ticket");

        if (returnedState == null || !constantTimeEquals(returnedState, session.appState)) {
            if ("session_expired".equals(returnedError)) {
                failPendingCall("نشست ورود گوگل منقضی شده است؛ لطفاً دوباره تلاش کنید.");
            } else {
                failPendingCall("تاییدیه بازگشت ورود گوگل معتبر نیست.");
            }
            return;
        }

        if (returnedError != null && !returnedError.trim().isEmpty()) {
            if ("cancelled".equals(returnedError)) {
                failPendingCall("ورود با حساب گوگل لغو شد.");
            } else {
                failPendingCall("احراز هویت گوگل تکمیل نشد؛ دوباره تلاش کنید.");
            }
            return;
        }

        if (ticket == null || ticket.trim().isEmpty()) {
            failPendingCall("کد تایید بازگشت از گوگل دریافت نشد.");
            return;
        }

        NETWORK_EXECUTOR.execute(() -> exchangeTicketForIdToken(session.apiBaseUrl, ticket, session.codeVerifier));
    }

    private void exchangeTicketForIdToken(String apiBaseUrl, String ticket, String codeVerifier) {
        HttpsURLConnection conn = null;
        try {
            URL url = new URL(apiBaseUrl + "/api/auth/google/exchange");
            conn = (HttpsURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setUseCaches(false);
            conn.setDoOutput(true);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Cache-Control", "no-store");

            JSONObject body = new JSONObject();
            body.put("ticket", ticket);
            body.put("codeVerifier", codeVerifier);
            byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payloadBytes);
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
            String rawResponse = readAll(stream);
            JSONObject json = rawResponse.isEmpty() ? new JSONObject() : new JSONObject(rawResponse);

            if (status < 200 || status >= 300) {
                String serverMsg = json.optString("error", "");
                failPendingCall(serverMsg.isEmpty() ? "تایید تیکت ورود گوگل ناموفق بود (" + status + ")." : serverMsg);
                return;
            }

            String idToken = json.optString("idToken", "");
            if (idToken.trim().isEmpty()) {
                failPendingCall("گوگل توکن ورود معتبری برنگرداند.");
                return;
            }

            resolvePendingCallWithToken(idToken);
        } catch (Exception e) {
            failPendingCall("خطا در ارتباط با سرور تایید گوگل؛ اتصال اینترنت یا VPN را بررسی کنید.");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void resolvePendingCallWithToken(String idToken) {
        PluginCall callToResolve;
        synchronized (stateLock) {
            cancelResumeTimeoutLocked();
            callToResolve = pendingCall;
            pendingCall = null;
            pendingCodeVerifier = null;
            pendingAppState = null;
            pendingApiBaseUrl = null;
            exchangeInFlight = false;
            if (callToResolve == null) {
                recoveredIdToken = idToken;
                recoveredExpiresAt = System.currentTimeMillis() + 60_000L;
            }
        }

        if (callToResolve != null) {
            JSObject result = new JSObject();
            result.put("idToken", idToken);
            callToResolve.resolve(result);
            if (getBridge() != null) {
                getBridge().releaseCall(callToResolve);
            }
        }
    }

    private void failPendingCall(String message) {
        PluginCall callToReject;
        synchronized (stateLock) {
            cancelResumeTimeoutLocked();
            callToReject = pendingCall;
            pendingCall = null;
            pendingCodeVerifier = null;
            pendingAppState = null;
            pendingApiBaseUrl = null;
            exchangeInFlight = false;
        }
        clearPrefs();

        if (callToReject != null) {
            callToReject.reject(message);
            if (getBridge() != null) {
                getBridge().releaseCall(callToReject);
            }
        }
    }

    private void clearPendingState() {
        synchronized (stateLock) {
            cancelResumeTimeoutLocked();
            if (pendingCall != null && getBridge() != null) {
                getBridge().releaseCall(pendingCall);
            }
            pendingCall = null;
            pendingCodeVerifier = null;
            pendingAppState = null;
            pendingApiBaseUrl = null;
            exchangeInFlight = false;
        }
        clearPrefs();
    }

    private void cancelResumeTimeoutLocked() {
        if (pendingCancelRunnable != null) {
            mainHandler.removeCallbacks(pendingCancelRunnable);
            pendingCancelRunnable = null;
        }
    }

    private void persistPendingSession(String codeVerifier, String appState, String apiBaseUrl) {
        Context ctx = getContext();
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_CODE_VERIFIER, codeVerifier)
            .putString(KEY_APP_STATE, appState)
            .putString(KEY_API_BASE_URL, apiBaseUrl)
            .putLong(KEY_EXPIRES_AT, System.currentTimeMillis() + PENDING_TTL_MS)
            .apply();
    }

    private PendingSession loadPendingSessionLocked() {
        if (pendingCodeVerifier != null && pendingAppState != null && pendingApiBaseUrl != null) {
            return new PendingSession(pendingCodeVerifier, pendingAppState, pendingApiBaseUrl);
        }
        Context ctx = getContext();
        if (ctx == null) return null;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String verifier = prefs.getString(KEY_CODE_VERIFIER, null);
        String appState = prefs.getString(KEY_APP_STATE, null);
        String apiBaseUrl = prefs.getString(KEY_API_BASE_URL, null);
        long expiresAt = prefs.getLong(KEY_EXPIRES_AT, 0L);
        if (verifier == null || appState == null || apiBaseUrl == null || System.currentTimeMillis() > expiresAt) {
            return null;
        }
        return new PendingSession(verifier, appState, apiBaseUrl);
    }

    private void clearPrefs() {
        Context ctx = getContext();
        if (ctx == null) return;
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply();
    }

    private static String sanitizeApiBaseUrl(String raw) {
        if (raw == null) return null;
        try {
            Uri uri = Uri.parse(raw.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return null;
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            if (!"tapnfc.ir".equals(host) && !"refigho.ai.studio".equals(host) && !host.endsWith(".refigho.ai.studio") && !host.endsWith(".run.app")) {
                return null;
            }
            String p = uri.getPath() == null ? "" : uri.getPath().replaceAll("/+$", "");
            return "https://" + uri.getAuthority() + p;
        } catch (Exception e) {
            return null;
        }
    }

    private static String generateRandomBase64Url(int byteCount) {
        byte[] bytes = new byte[byteCount];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static String sha256Base64Url(String value) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(hash, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(
            a.getBytes(StandardCharsets.UTF_8),
            b.getBytes(StandardCharsets.UTF_8)
        );
    }

    private static String readAll(InputStream stream) {
        if (stream == null) return "";
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
