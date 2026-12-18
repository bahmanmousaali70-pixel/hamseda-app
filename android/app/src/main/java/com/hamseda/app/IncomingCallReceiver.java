package com.refigho.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.telephony.TelephonyManager;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

public class IncomingCallReceiver extends BroadcastReceiver {
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static Runnable pendingUnknownFallback = null;
    private static long lastHandledRingAtMs = 0L;
    private static String lastHandledNumber = "";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) {
            return;
        }

        String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) {
            context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE)
                    .edit().putBoolean("phone_call_active", true).apply();
            cancelPendingFallback();
            lastHandledRingAtMs = 0L;
            lastHandledNumber = "";
            if (CallProxyController.isOutgoingProxyCallActive()) {
                CallProxyController.onOutgoingOffhook(context);
            } else {
                CallAnnouncerService.stopActive(context);
            }
            return;
        }
        if (TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
            context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE)
                    .edit().putBoolean("phone_call_active", false).apply();
            cancelPendingFallback();
            lastHandledRingAtMs = 0L;
            lastHandledNumber = "";
            CallProxyController.onCallEnded(context);
            CallAnnouncerService.stopActive(context);
            // Let the telephony audio route settle before replaying queued speech.
            MAIN_HANDLER.postDelayed(() -> CallAnnouncerService.flushDeferredAnnouncements(context), 1200L);
            return;
        }

        if (!TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("announce_calls_enabled", true)) {
            return;
        }

        final Context appCtx = context.getApplicationContext();
        // Caller-number data is handled only while the user has selected Refigho
        // as the Assistant handler; otherwise announce a generic incoming call.
        if (!RoozhayeNativePlugin.isAssistantRoleHeld(appCtx)) {
            dispatchCallAnnouncement(appCtx, prefs, null, false);
            return;
        }
        final boolean hasNumberExtra = intent.hasExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
        final String incomingNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);

        // Android 9+ sends two PHONE_STATE=RINGING broadcasts: the first often omits EXTRA_INCOMING_NUMBER,
        // and the second ~150-400ms later carries the actual number. Wait briefly before falling back to "تماس ناشناس".
        if (!hasNumberExtra) {
            long now = System.currentTimeMillis();
            if (now - lastHandledRingAtMs < 5000L) {
                return;
            }
            cancelPendingFallback();
            pendingUnknownFallback = () -> {
                pendingUnknownFallback = null;
                if (System.currentTimeMillis() - lastHandledRingAtMs < 5000L) {
                    return;
                }
                dispatchCallAnnouncement(appCtx, prefs, null, true);
            };
            MAIN_HANDLER.postDelayed(pendingUnknownFallback, 650L);
            return;
        }

        cancelPendingFallback();

        String normalizedNum = incomingNumber != null ? incomingNumber.trim() : "";
        long now = System.currentTimeMillis();
        if (now - lastHandledRingAtMs < 5000L && normalizedNum.equals(lastHandledNumber)) {
            return;
        }
        lastHandledRingAtMs = now;
        lastHandledNumber = normalizedNum;

        dispatchCallAnnouncement(appCtx, prefs, normalizedNum, true);
    }

    private static void cancelPendingFallback() {
        if (pendingUnknownFallback != null) {
            MAIN_HANDLER.removeCallbacks(pendingUnknownFallback);
            pendingUnknownFallback = null;
        }
    }

    private void dispatchCallAnnouncement(Context context, SharedPreferences prefs, String incomingNumber, boolean assistantRoleHeld) {
        String knownName = lookupContactName(context, incomingNumber);
        boolean unknownNumber = incomingNumber != null && !incomingNumber.trim().isEmpty()
                && (knownName == null || knownName.trim().isEmpty()
                    || knownName.trim().equals(incomingNumber.trim()));
        if (unknownNumber && assistantRoleHeld
                && prefs.getBoolean("call_online_reputation_enabled", true)) {
            new Thread(() -> {
                String warning = checkOnlineReputation(incomingNumber.trim());
                MAIN_HANDLER.post(() -> dispatchInternal(context, prefs, incomingNumber, assistantRoleHeld, warning));
            }).start();
            return;
        }
        dispatchInternal(context, prefs, incomingNumber, assistantRoleHeld, "");
    }

    private String checkOnlineReputation(String number) {
        try {
            java.net.URL url = new java.net.URL("https://tapnfc.ir/refigho-api/api-proxy/api/call-reputation");
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(3000);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setDoOutput(true);
            String payload = new JSONObject().put("number", number).toString();
            try (java.io.OutputStream os = conn.getOutputStream()) {
                os.write(payload.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() != 200) return "";
            StringBuilder sb = new StringBuilder();
            try (java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.InputStreamReader(conn.getInputStream(), java.nio.charset.StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject json = new JSONObject(sb.toString());
            if (json.optBoolean("reported", false)) {
                return "هشدار حساس: این شماره در اینترنت به‌عنوان مزاحم یا کلاهبردار گزارش شده است؛ با احتیاط کامل پاسخ دهید";
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private void dispatchInternal(Context context, SharedPreferences prefs, String incomingNumber, boolean assistantRoleHeld, String onlineWarning) {
        lastHandledRingAtMs = System.currentTimeMillis();

        String callerName = lookupContactName(context, incomingNumber);
        if (callerName == null || callerName.trim().isEmpty()) {
            callerName = (incomingNumber != null && !incomingNumber.trim().isEmpty())
                    ? incomingNumber.trim()
                    : "تماس ناشناس";
        }

        if (SmsAnnouncementPolicy.isBlockedSenderOrNumber(context, incomingNumber, callerName)) {
            return;
        }

        String displayOrPhonetic = FinglishPhoneticHelper.resolveSenderDisplayName(context, callerName);
        String spokenText = "تماس ورودی از طرف " + displayOrPhonetic;
        String riskWarning = onlineWarning != null && !onlineWarning.isEmpty()
                ? onlineWarning
                : detectCallRisk(prefs, incomingNumber, callerName, assistantRoleHeld);
        if (!riskWarning.isEmpty()) {
            spokenText = riskWarning + ". " + spokenText;
            SmsPromptActionReceiver.showCallRiskNotification(context, incomingNumber, callerName, riskWarning);
        }
        boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
        String voiceName = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
        int repeat = 2;

        try {
            String jsonStr = prefs.getString("callers_json", "[]");
            JSONArray arr = new JSONArray(jsonStr);
            String normalizedTarget = callerName.trim().toLowerCase();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String name = obj.optString("name", "").trim();
                String latinAlias = obj.optString("latinAlias", "").trim();
                String phonetic = obj.optString("persianPhonetic", "").trim();
                if ((!name.isEmpty() && name.equalsIgnoreCase(normalizedTarget))
                        || (!latinAlias.isEmpty() && latinAlias.equalsIgnoreCase(normalizedTarget))) {
                    String template = obj.optString("template", "تماس ورودی از طرف {name}");
                    String nameForSpeech = !phonetic.isEmpty() ? phonetic : name;
                    spokenText = template.replace("{name}", nameForSpeech);
                    isMale = "male".equals(obj.optString("voiceGender", "female"));
                    String customVoice = obj.optString("voiceName", "").trim();
                    if (!customVoice.isEmpty()) {
                        voiceName = customVoice;
                    } else {
                        voiceName = isMale ? "Charon" : "Kore";
                    }
                    repeat = obj.optInt("repeatCount", 2);
                    break;
                }
            }
        } catch (Exception ignored) {
        }

        CallAnnouncerService.announce(
                context,
                riskWarning.isEmpty() ? "تماس ورودی: " + callerName : "⚠️ هشدار تماس مشکوک",
                spokenText,
                voiceName,
                isMale,
                repeat,
                true
        );
    }


    // Local pattern and prefix screening only; no phone number is sent to external services.
    private String detectCallRisk(SharedPreferences prefs, String number, String resolvedName, boolean assistantRoleHeld) {
        if (!prefs.getBoolean("call_scam_warning_enabled", true)) return "";
        String trimmedNum = number != null ? number.trim() : "";
        boolean isSavedContact = resolvedName != null
                && !resolvedName.trim().isEmpty()
                && !resolvedName.trim().equals(trimmedNum)
                && !"تماس ناشناس".equals(resolvedName.trim());
        if (isSavedContact) return "";

        if (trimmedNum.isEmpty()) {
            if (assistantRoleHeld && prefs.getBoolean("call_warn_unsaved", true)) {
                return "هشدار احتیاطی: شماره تماس مخفی یا ناشناس است؛ با احتیاط پاسخ دهید";
            }
            return "";
        }

        String normalized = trimmedNum.replaceAll("[^0-9+]", "");
        String digits = normalized.replace("+", "");
        String operatorService = digits.startsWith("0098") ? digits.substring(4) : (digits.startsWith("98") ? digits.substring(2) : digits);
        // Verified customer-care numbers for MCI, Irancell and Rightel.
        // These official support lines should never trigger an unknown-caller warning.
        if ("9990".equals(operatorService) || "09129990".equals(operatorService) || "9129990".equals(operatorService)
                || "700".equals(operatorService) || "09377000000".equals(operatorService) || "9377000000".equals(operatorService)
                || "200".equals(operatorService) || "09202000000".equals(operatorService) || "9202000000".equals(operatorService)) {
            return "";
        }

        boolean foreignInternational =
                (normalized.startsWith("+") && !normalized.startsWith("+98")) ||
                (digits.startsWith("00") && !digits.startsWith("0098"));
        if (foreignInternational) {
            return "هشدار کلاهبرداری احتمالی: تماس بین‌المللی از شماره ناشناس خارجی است؛ با احتیاط پاسخ دهید";
        }

        boolean officialIranService =
                digits.equals("110") || digits.equals("112") || digits.equals("114") ||
                digits.equals("115") || digits.equals("118") || digits.equals("123") ||
                digits.equals("124") || digits.equals("125") || digits.equals("137") ||
                digits.equals("190") || digits.equals("194") || digits.equals("195") ||
                digits.equals("197") || digits.equals("199") || digits.equals("111");

        boolean repeatedPattern = digits.matches(".*(\\d)\\1{5,}.*");
        boolean weirdLength = (!officialIranService && digits.length() > 0 && (digits.length() < 5 || digits.length() > 14));
        boolean premiumOrUnusual =
                normalized.startsWith("+881") || normalized.startsWith("+882") ||
                normalized.startsWith("+883") || normalized.startsWith("+870") ||
                normalized.startsWith("+979") || normalized.startsWith("+99") ||
                digits.startsWith("0900") || digits.startsWith("909") ||
                digits.startsWith("449") || repeatedPattern || weirdLength;

        if (premiumOrUnusual) {
            return "هشدار کلاهبرداری احتمالی: این شماره دارای پیش‌شماره پرهزینه یا الگوی غیرمعمول است؛ با احتیاط پاسخ دهید";
        }

        if (assistantRoleHeld && prefs.getBoolean("call_warn_unsaved", true)) {
            return "احتیاط: این شماره در مخاطبین شما ذخیره نشده است";
        }
        return "";
    }


    private String lookupContactName(Context context, String phoneNumber) {
        if (phoneNumber == null || phoneNumber.trim().isEmpty()) return null;
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            Uri uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phoneNumber));
            try (Cursor cursor = context.getContentResolver().query(
                    uri,
                    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME},
                    null,
                    null,
                    null
            )) {
                if (cursor != null && cursor.moveToFirst()) {
                    String found = cursor.getString(0);
                    if (found != null && !found.trim().isEmpty()) {
                        return found;
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return FinglishPhoneticHelper.resolvePhoneToSyncedName(context, phoneNumber);
    }
}
