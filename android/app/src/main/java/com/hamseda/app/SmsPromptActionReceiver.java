package com.refigho.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class SmsPromptActionReceiver extends BroadcastReceiver {
    public static final String ACTION_READ = "com.refigho.app.SMS_PROMPT_READ";
    public static final String ACTION_SKIP = "com.refigho.app.SMS_PROMPT_SKIP";
    public static final String ACTION_BLOCK = "com.refigho.app.SMS_PROMPT_BLOCK";
    public static final String ACTION_BLOCK_CALL = "com.refigho.app.CALL_RISK_BLOCK";
    public static final String ACTION_DISMISS_CALL = "com.refigho.app.CALL_RISK_DISMISS";

    private static final String CHANNEL_ID = "refigho_sms_choice";
    private static final String CALL_RISK_CHANNEL_ID = "refigho_call_risk";
    private static final String EXTRA_SENDER = "sms_sender";
    private static final String EXTRA_NAME = "sms_sender_name";
    private static final String EXTRA_BODY = "sms_body";
    private static final String PREFS_NAME = "rmz_native_prefs";
    private static final String KEY_BLOCKED_SENDERS = "sms_blocked_senders";
    private static final String KEY_BLOCKED_ENTRIES_JSON = "sms_blocked_entries_json";

    public static final int NOTIFICATION_ID = 74120;
    public static final int CALL_RISK_NOTIFICATION_ID = 74125;

    private static final int REQ_READ = 74121;
    private static final int REQ_SKIP = 74122;
    private static final int REQ_BLOCK = 74123;
    private static final int REQ_CALL_BLOCK = 74126;
    private static final int REQ_CALL_DISMISS = 74127;

    public static void show(Context context, String sender, String senderName, String body) {
        show(context, sender, senderName, body, "");
    }

    public static void show(Context context, String sender, String senderName, String body, String riskWarning) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return;
        }

        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "انتخاب برای پیامک", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("انتخاب اینکه پیامک هنگام پخش ویدیو خوانده شود یا نه");
            manager.createNotificationChannel(channel);
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
        String voiceName = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
        String displaySender = (senderName == null || senderName.trim().isEmpty())
                ? ((sender != null && !sender.trim().isEmpty()) ? sender.trim() : "فرستنده ناشناس")
                : senderName.trim();

        String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(
                context, displaySender, body, "پیامک جدید");
        if (riskWarning != null && !riskWarning.trim().isEmpty() && spoken != null && !spoken.trim().isEmpty()) {
            spoken = riskWarning.trim() + ". " + spoken;
        }

        PendingIntent read = buildReadServiceIntent(context, sender, displaySender, body, spoken, voiceName, isMale);
        PendingIntent skip = buildBroadcastActionIntent(context, ACTION_SKIP, REQ_SKIP, sender, displaySender, body);
        PendingIntent block = buildBroadcastActionIntent(context, ACTION_BLOCK, REQ_BLOCK, sender, displaySender, body);

        boolean hasRisk = riskWarning != null && !riskWarning.trim().isEmpty();
        String title = hasRisk
                ? ("⚠️ پیامک مشکوک از " + displaySender)
                : ("رفیقو: پیامک جدید از " + displaySender);
        String subtitle = hasRisk
                ? riskWarning.trim()
                : "ویدیو قطع نمی‌شود؛ یکی از دکمه‌های زیر را بزنید";
        String preview = body != null ? body.trim() : "";
        String bigText = hasRisk
                ? (riskWarning.trim() + (preview.isEmpty() ? "" : ("\n\nمتن پیام: " + preview)))
                : (preview.isEmpty() ? subtitle : preview);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setStyle(new NotificationCompat.BigTextStyle()
                        .setBigContentTitle(title)
                        .bigText(bigText))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .addAction(0, "بخون", read)
                .addAction(0, "نخون", skip)
                .addAction(0, "مسدود کن", block);

        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build());
        } catch (SecurityException ignored) {
        }
    }

    public static void showCallRiskNotification(Context context, String number, String callerName, String riskWarning) {
        if (riskWarning == null || riskWarning.trim().isEmpty()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return;
        }

        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CALL_RISK_CHANNEL_ID, "هشدار تماس مشکوک", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("هشدار تماس‌های ناشناس، بین‌المللی یا مشکوک به کلاهبرداری");
            manager.createNotificationChannel(channel);
        }

        String blockKey = (number != null && !number.trim().isEmpty()) ? number.trim() : (callerName != null ? callerName.trim() : "");
        String displayName = (callerName != null && !callerName.trim().isEmpty())
                ? callerName.trim()
                : (!blockKey.isEmpty() ? blockKey : "شماره ناشناس");

        PendingIntent dismiss = buildBroadcastActionIntent(context, ACTION_DISMISS_CALL, REQ_CALL_DISMISS, blockKey, displayName, "");
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CALL_RISK_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle("⚠️ هشدار تماس مشکوک: " + displayName)
                .setContentText(riskWarning.trim())
                .setStyle(new NotificationCompat.BigTextStyle()
                        .setBigContentTitle("⚠️ هشدار تماس مشکوک: " + displayName)
                        .bigText(riskWarning.trim() + (!blockKey.isEmpty() ? ("\nشماره: " + blockKey) : "")))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true);

        if (!blockKey.isEmpty()) {
            PendingIntent block = buildBroadcastActionIntent(context, ACTION_BLOCK_CALL, REQ_CALL_BLOCK, blockKey, displayName, "");
            builder.addAction(0, "دیگر اعلام نکن", block);
        }
        builder.addAction(0, "بستن هشدار", dismiss);

        try {
            NotificationManagerCompat.from(context).notify(CALL_RISK_NOTIFICATION_ID, builder.build());
        } catch (SecurityException ignored) {
        }
    }

    private static PendingIntent buildReadServiceIntent(
            Context context,
            String sender,
            String senderName,
            String body,
            String spoken,
            String voiceName,
            boolean isMale
    ) {
        if (spoken == null || spoken.trim().isEmpty()) {
            return buildBroadcastActionIntent(context, ACTION_READ, REQ_READ, sender, senderName, body);
        }
        Context appCtx = context.getApplicationContext();
        Intent serviceIntent = new Intent(appCtx, CallAnnouncerService.class);
        serviceIntent.setPackage(appCtx.getPackageName());
        serviceIntent.setAction(ACTION_READ);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_TITLE, "پیامک جدید");
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_TEXT, spoken);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_IS_MALE, isMale);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_VOICE_NAME, voiceName);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_REPEAT, 1);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_IS_CALL, false);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_FORCE_OFFLINE, true);
        serviceIntent.putExtra(CallAnnouncerService.EXTRA_CANCEL_PROMPT_NOTIF_ID, NOTIFICATION_ID);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(appCtx, REQ_READ, serviceIntent, flags);
        }
        return PendingIntent.getService(appCtx, REQ_READ, serviceIntent, flags);
    }

    private static PendingIntent buildBroadcastActionIntent(
            Context context,
            String action,
            int requestCode,
            String sender,
            String senderName,
            String body
    ) {
        Context appCtx = context.getApplicationContext();
        Intent intent = new Intent(appCtx, SmsPromptActionReceiver.class);
        intent.setPackage(appCtx.getPackageName());
        intent.setAction(action);
        intent.putExtra(EXTRA_SENDER, sender);
        intent.putExtra(EXTRA_NAME, senderName);
        intent.putExtra(EXTRA_BODY, body);
        return PendingIntent.getBroadcast(
                appCtx,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        final PendingResult pendingResult = goAsync();
        final Context appCtx = context.getApplicationContext();
        try {
            String action = intent.getAction();
            String sender = intent.getStringExtra(EXTRA_SENDER);
            String name = intent.getStringExtra(EXTRA_NAME);
            String body = intent.getStringExtra(EXTRA_BODY);

            if (ACTION_DISMISS_CALL.equals(action)) {
                NotificationManagerCompat.from(appCtx).cancel(CALL_RISK_NOTIFICATION_ID);
                return;
            }
            if (ACTION_BLOCK_CALL.equals(action)) {
                NotificationManagerCompat.from(appCtx).cancel(CALL_RISK_NOTIFICATION_ID);
                String target = (sender != null && !sender.trim().isEmpty()) ? sender.trim() : (name != null ? name.trim() : "");
                if (!target.isEmpty()) {
                    addBlockedEntry(appCtx, target, name != null && !name.trim().isEmpty() ? name.trim() : target, "call");
                    showToast(appCtx, "شماره «" + target + "» در لیست مسدود شده‌ها ذخیره شد.");
                }
                return;
            }

            NotificationManagerCompat.from(appCtx).cancel(NOTIFICATION_ID);
            if (ACTION_SKIP.equals(action)) {
                return;
            }

            if (ACTION_BLOCK.equals(action)) {
                String target = (sender != null && !sender.trim().isEmpty())
                        ? sender.trim()
                        : (name != null ? name.trim() : "");
                if (!target.isEmpty()) {
                    String label = (name != null && !name.trim().isEmpty()) ? name.trim() : target;
                    addBlockedEntry(appCtx, target, label, "sms");
                    showToast(appCtx, "اعلان‌های رفیقو برای فرستنده «" + label + "» متوقف شد.");
                }
                return;
            }

            if (ACTION_READ.equals(action)) {
                if (body == null || body.trim().isEmpty()) {
                    showToast(appCtx, "متن پیامک برای خواندن در دسترس نیست.");
                    return;
                }
                SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
                String voiceName = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
                String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(
                        appCtx, name, body, "پیامک جدید");
                if (spoken == null || spoken.trim().isEmpty()) {
                    showToast(appCtx, "متن قابل خواندنی در پیامک پیدا نشد.");
                    return;
                }
                CallAnnouncerService.announcePrivate(
                        appCtx, "پیامک جدید", spoken, voiceName, isMale, 1);
            }
        } finally {
            if (pendingResult != null) {
                pendingResult.finish();
            }
        }
    }

    private static void showToast(Context context, String message) {
        new Handler(Looper.getMainLooper()).post(() ->
                Toast.makeText(context, message, Toast.LENGTH_LONG).show());
    }

    private static String normalizeBlockedKey(String raw) {
        return raw == null ? "" : raw.trim().replaceAll("\\s+", " ");
    }

    private static String dedupeKey(String raw) {
        String clean = normalizeBlockedKey(raw).toLowerCase();
        String phone = SmsAnnouncementPolicy.normalizeComparablePhone(clean);
        return phone.length() >= 4 ? ("p:" + phone) : ("t:" + clean);
    }

    private static Map<String, JSONObject> readMergedBlockedMap(SharedPreferences prefs) {
        Map<String, JSONObject> map = new LinkedHashMap<>();
        String jsonRaw = prefs.getString(KEY_BLOCKED_ENTRIES_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(jsonRaw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String key = normalizeBlockedKey(obj.optString("key", ""));
                if (key.isEmpty()) continue;
                String dKey = dedupeKey(key);
                if (!map.containsKey(dKey)) {
                    JSONObject clean = new JSONObject();
                    clean.put("key", key);
                    clean.put("label", normalizeBlockedKey(obj.optString("label", key)));
                    String t = obj.optString("type", "sms");
                    clean.put("type", "call".equals(t) || "manual".equals(t) ? t : "sms");
                    clean.put("blockedAt", obj.optLong("blockedAt", System.currentTimeMillis()));
                    map.put(dKey, clean);
                }
            }
        } catch (Exception ignored) {
        }

        String rawSenders = prefs.getString(KEY_BLOCKED_SENDERS, "");
        if (rawSenders != null && !rawSenders.trim().isEmpty()) {
            for (String item : rawSenders.split("[\\n,;]+")) {
                String key = normalizeBlockedKey(item);
                if (key.isEmpty()) continue;
                String dKey = dedupeKey(key);
                if (!map.containsKey(dKey)) {
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("key", key);
                        obj.put("label", key);
                        obj.put("type", "manual");
                        obj.put("blockedAt", System.currentTimeMillis());
                        map.put(dKey, obj);
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        return map;
    }

    private static void commitBlockedMap(SharedPreferences prefs, Map<String, JSONObject> map) {
        JSONArray arr = new JSONArray();
        List<String> lines = new ArrayList<>();
        for (JSONObject obj : map.values()) {
            arr.put(obj);
            String key = obj.optString("key", "").trim();
            if (!key.isEmpty()) {
                lines.add(key);
            }
        }
        StringBuilder blockedText = new StringBuilder();
        for (String line : lines) {
            if (blockedText.length() > 0) blockedText.append('\n');
            blockedText.append(line);
        }
        prefs.edit()
                .putString(KEY_BLOCKED_SENDERS, blockedText.toString())
                .putString(KEY_BLOCKED_ENTRIES_JSON, arr.toString())
                .commit();
    }

    public static synchronized boolean addBlockedEntry(Context context, String rawKey, String rawLabel, String type) {
        String key = normalizeBlockedKey(rawKey);
        if (key.isEmpty()) return false;
        String label = normalizeBlockedKey(rawLabel);
        if (label.isEmpty()) label = key;
        String safeType = "call".equals(type) || "manual".equals(type) ? type : "sms";

        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Map<String, JSONObject> map = readMergedBlockedMap(prefs);
        String dKey = dedupeKey(key);
        try {
            JSONObject obj = new JSONObject();
            obj.put("key", key);
            obj.put("label", label);
            obj.put("type", safeType);
            obj.put("blockedAt", System.currentTimeMillis());
            map.put(dKey, obj);
            commitBlockedMap(prefs, map);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static synchronized boolean removeBlockedEntry(Context context, String rawKey) {
        String key = normalizeBlockedKey(rawKey);
        if (key.isEmpty()) return false;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Map<String, JSONObject> map = readMergedBlockedMap(prefs);
        String dKey = dedupeKey(key);
        boolean removed = map.remove(dKey) != null;
        if (!removed) {
            // Also check literal lowercase match just in case
            String lower = key.toLowerCase();
            String matchKey = null;
            for (Map.Entry<String, JSONObject> entry : map.entrySet()) {
                if (entry.getValue().optString("key", "").trim().toLowerCase().equals(lower)) {
                    matchKey = entry.getKey();
                    break;
                }
            }
            if (matchKey != null) {
                map.remove(matchKey);
                removed = true;
            }
        }
        if (removed) {
            commitBlockedMap(prefs, map);
        }
        return removed;
    }

    public static synchronized void replaceBlockedSendersFromPolicy(Context context, String newlineList) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Map<String, JSONObject> previous = readMergedBlockedMap(prefs);
        Map<String, JSONObject> next = new LinkedHashMap<>();
        // SMS filter settings may sync an older SMS-only list. Keep call entries
        // added from the suspicious-call prompt so that a policy sync cannot erase them.
        for (Map.Entry<String, JSONObject> entry : previous.entrySet()) {
            JSONObject value = entry.getValue();
            if (value != null && "call".equals(value.optString("type", ""))) {
                next.put(entry.getKey(), value);
            }
        }
        if (newlineList != null && !newlineList.trim().isEmpty()) {
            for (String item : newlineList.split("[\\n,;]+")) {
                String key = normalizeBlockedKey(item);
                if (key.isEmpty()) continue;
                String dKey = dedupeKey(key);
                if (previous.containsKey(dKey)) {
                    next.put(dKey, previous.get(dKey));
                } else {
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("key", key);
                        obj.put("label", key);
                        obj.put("type", "manual");
                        obj.put("blockedAt", System.currentTimeMillis());
                        next.put(dKey, obj);
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        commitBlockedMap(prefs, next);
    }

    public static synchronized String getBlockedEntriesJson(Context context) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Map<String, JSONObject> map = readMergedBlockedMap(prefs);
        JSONArray arr = new JSONArray();
        for (JSONObject obj : map.values()) {
            arr.put(obj);
        }
        return arr.toString();
    }
}
