package com.refigho.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import androidx.core.content.ContextCompat;

public class IncomingSmsReceiver extends BroadcastReceiver {
    private static long lastSmsAtMs = 0L;
    private static String lastSmsFingerprint = "";

    public static synchronized boolean shouldSkipDuplicateSms(String sender, String body) {
        long now = System.currentTimeMillis();
        String normSender = sender != null ? sender.trim().toLowerCase() : "";
        String normBody = body != null ? body.trim().replaceAll("\\s+", " ") : "";
        String fp = normSender + "::" + normBody;
        if (now - lastSmsAtMs < 6000L && fp.equals(lastSmsFingerprint)) {
            return true;
        }
        lastSmsAtMs = now;
        lastSmsFingerprint = fp;
        return false;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) {
            return;
        }
        // Stop processing SMS immediately if the user removes Refigho as Assistant.
        if (!RoozhayeNativePlugin.isAssistantRoleHeld(context)) return;

        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("announce_sms_enabled", true)) {
            return;
        }

        SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (messages == null || messages.length == 0) {
            return;
        }

        String originatingAddress = messages[0].getDisplayOriginatingAddress();
        StringBuilder fullBody = new StringBuilder();
        for (SmsMessage msg : messages) {
            if (msg != null && msg.getMessageBody() != null) {
                fullBody.append(msg.getMessageBody());
            }
        }

        String body = fullBody.toString().trim();
        if (body.length() > 450) {
            body = body.substring(0, 450);
        }

        String senderName = lookupContactName(context, originatingAddress);
        if (senderName == null || senderName.trim().isEmpty()) {
            senderName = (originatingAddress != null && !originatingAddress.trim().isEmpty())
                    ? originatingAddress.trim()
                    : "فرستنده ناشناس";
        }

        if (shouldSkipDuplicateSms(senderName, body)) {
            return;
        }
        if (!SmsAnnouncementPolicy.shouldAnnounce(context, originatingAddress, senderName, body)) {
            return;
        }

        boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
        String voiceName = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
        String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(context, senderName, body, "پیامک جدید");
        String riskWarning = detectSmsRisk(body);
        if (!riskWarning.isEmpty()) {
            spoken = riskWarning + ". " + spoken;
        }
        String notifLabel = !riskWarning.isEmpty()
                ? "⚠️ هشدار امنیتی پیامک"
                : (SmsAnnouncementPolicy.isNumericOrShortcodeSender(senderName)
                    ? "پیامک جدید"
                    : ("پیامک جدید: " + senderName));

        // In a social app or during video: ask first, read only on button confirm.
        boolean socialForeground = ForegroundAppDetector.isSocialAppForeground(context);
        if (socialForeground || MediaPlaybackWatcher.shouldDeferSmsForVideo(context)) {
            SmsPromptActionReceiver.show(context, originatingAddress, senderName, body, riskWarning,
                    "پیامک جدید رسید؛ بخونمش؟ ۱۰ ثانیه فرصت داری، با دکمه‌های زیر انتخاب کن.");
            if (socialForeground) {
                CallAnnouncerService.announcePrivate(
                        context.getApplicationContext(),
                        "پیامک جدید",
                        "پیامک جدید رسید. بخونمش؟ ۱۰ ثانیه فرصت داری، با دکمه‌های اعلان انتخاب کن.",
                        voiceName, isMale, 1);
            }
            return;
        }

        // Music and ordinary idle use keep the existing brief audio announcement behavior.
        CallAnnouncerService.announcePrivate(
                context.getApplicationContext(),
                notifLabel,
                spoken,
                voiceName,
                isMale,
                1
        );
    }


    // Sender lookup and risk checks run on-device. SMS announcements bypass Refigho's remote TTS endpoint.
    private String detectSmsRisk(String body) {
        if (body == null || body.trim().isEmpty()) return "";
        String text = body.toLowerCase();
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(?i)(?:https?://|www\\.)([^\\s/\"'<>]+)")
                .matcher(text);
        if (!m.find()) {
            // bare domain without scheme
            m = java.util.regex.Pattern
                    .compile("(?i)\\b([a-z0-9-]+(?:\\.[a-z0-9-]+)+\\.(?:ir|com|net|org|io|app|xyz|online|site|shop|link|info|biz|cc|me|co))\\b")
                    .matcher(text);
            if (!m.find()) return "";
        }
        String host = m.group(1).replaceFirst("^www\\.", "").split(":")[0];
        // Familiar, official sources behave normally.
        String[] trustedSuffixes = {
            "irancell.ir", "mci.ir", "rightel.ir", "hamrah aval", "gov.ir", "ac.ir",
            "mellat.ir", "bankmellat.ir", "bmi.ir", "saderat.ir", "bsi.ir", "tejaratbank.ir",
            "banksepah.ir", "refah-bank.ir", "bki.ir", "bank-maskan.ir", "sb24.ir",
            "parsian-bank.ir", "bpi.ir", "enbank.ir", "bankday.ir", "sina.ir",
            "karafarinbank.ir", "sarmayehbank.ir", "qmb.ir", "resalatbank.ir",
            "blubank.ir", "shaparak.ir", "digikala.com", "aparat.com", "divar.ir",
            "snapp.ir", "tapsi.ir", "filimo.com", "namava.ir", "telewebion.com",
            "myket.ir", "cafebazaar.ir", "google.com", "microsoft.com", "apple.com",
            "instagram.com", "telegram.org", "whatsapp.com", "youtube.com"
        };
        for (String trusted : trustedSuffixes) {
            if (host.equals(trusted) || host.endsWith("." + trusted)) return "";
        }
        boolean punycode = host.contains("xn--");
        boolean rawIp = host.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}");
        boolean shortLink = host.matches("(bit\\.ly|tinyurl\\.com|t\\.co|is\\.gd|cutt\\.ly|rb\\.gy|ow\\.ly|goo\\.gl|shorturl\\.at|rebrand\\.ly)");
        boolean urgent = text.matches("(?s).*(مسدود|قطع می‌شود|جایزه|برنده شدید|فوری|تایید حساب|تأیید حساب|کد فعال‌سازی|پرداخت ناموفق|حساب شما|رمز|واریز|برداشت).*");
        boolean lookalike = host.matches(".*(irancell|mellat|melli|saderat|tejarat|sepah|refah|parsian|pasargad|shaparak|digikala|snapp|bank).*")
                && !host.endsWith(".ir");
        boolean riskyTld = host.matches(".*\\.(xyz|top|click|zip|mov|quest|rest|fit|gq|tk|ml|cf|ga)$");
        if (punycode || rawIp || lookalike) {
            return "هشدار امنیتی حساس: لینک این پیامک مشکوک به جعل است؛ روی آن نزنید";
        }
        if (shortLink && urgent) {
            return "هشدار امنیتی حساس: پیامک فوری با لینک کوتاه‌شده است؛ روی لینک نزنید";
        }
        if (riskyTld && urgent) {
            return "هشدار امنیتی حساس: پیامک فوری با لینک ناشناس است؛ روی لینک نزنید";
        }
        if (urgent && text.contains("http://")) {
            return "احتیاط امنیتی: پیامک فوری با لینک ناامن است؛ پیش از باز کردن بررسی کنید";
        }
        // Ordinary link without malicious indicators: no alarm.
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
