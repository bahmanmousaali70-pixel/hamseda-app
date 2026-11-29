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
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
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
        boolean isFinancial = SmsAnnouncementPolicy.isFinancialOrOtpSms(context, originatingAddress, senderName, body);
        if (isFinancial) SmsAnnouncementPolicy.rememberFinancialSender(context, originatingAddress, senderName);
        if (isFinancial) {
            if (SmsAnnouncementPolicy.isSenderExplicitlyBlocked(context, originatingAddress, senderName)) return;
        } else if (!SmsAnnouncementPolicy.shouldAnnounce(context, originatingAddress, senderName, body)) {
            return;
        }

        boolean isPromotional = SmsAnnouncementPolicy.isPromotionalSms(originatingAddress + " " + senderName, body);
        // When another app is in front (video, social media, browser, etc.), never interrupt
        // with spoken SMS. Ask first using a private notification action.
        if (!MainActivity.isInForeground() || isPromotional || isFinancial) {
            postSmsApprovalNotification(context, originatingAddress, senderName, body, isPromotional, isFinancial, prefs);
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

        CallAnnouncerService.announcePrivate(
                context.getApplicationContext(),
                notifLabel,
                spoken,
                voiceName,
                isMale,
                1
        );
    }



    private static final String SMS_APPROVAL_CHANNEL = "refigho_sms_approval";
    private static final String EXTRA_SMS_SENDER = "refigho_sms_sender";
    private static final String EXTRA_SMS_NAME = "refigho_sms_name";
    private static final String EXTRA_SMS_BODY = "refigho_sms_body";
    private static final String EXTRA_SMS_PROMO = "refigho_sms_promo";
    private static final String EXTRA_SMS_VOICE = "refigho_sms_voice";
    private static final String EXTRA_SMS_MALE = "refigho_sms_male";
    private static final String EXTRA_SMS_SENSITIVE = "refigho_sms_sensitive";
    private static final int SMS_APPROVAL_BASE_ID = 8400;

    private static void postSmsApprovalNotification(Context context, String sender, String senderName,
            String body, boolean promotional, boolean sensitive, SharedPreferences prefs) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(SMS_APPROVAL_CHANNEL,
                    "اجازه خواندن پیامک", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("پیش از خواندن صوتی پیامک، اجازه کاربر را می‌گیرد.");
            manager.createNotificationChannel(channel);
        }
        int id = SMS_APPROVAL_BASE_ID + Math.abs((sender + body + System.currentTimeMillis()).hashCode() % 100000);
        boolean isMale = "male".equals(prefs.getString("default_voice_gender", "female"));
        String voice = prefs.getString("default_voice_name", isMale ? "Charon" : "Kore");
        Intent readIntent = new Intent(context, SmsApprovalReceiver.class)
                .setAction(SmsApprovalReceiver.ACTION_READ)
                .putExtra(EXTRA_SMS_SENDER, sender)
                .putExtra(EXTRA_SMS_NAME, senderName)
                .putExtra(EXTRA_SMS_BODY, body)
                .putExtra(EXTRA_SMS_VOICE, voice)
                .putExtra(EXTRA_SMS_MALE, isMale)
                .putExtra(EXTRA_SMS_SENSITIVE, sensitive);
        PendingIntent readPending = PendingIntent.getBroadcast(context, id,
                readIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent blockIntent = new Intent(context, SmsApprovalReceiver.class)
                .setAction(SmsApprovalReceiver.ACTION_BLOCK)
                .putExtra(EXTRA_SMS_SENDER, sender)
                .putExtra(EXTRA_SMS_NAME, senderName);
        PendingIntent blockPending = PendingIntent.getBroadcast(context, id + 1,
                blockIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String title = sensitive ? "پیام مالی یا رمز یک‌بارمصرف دریافت شد" : (promotional ? "پیام تبلیغاتی دریافت شد" : "پیامک جدید");
        String detail = sensitive
                ? "برای حفاظت از حریم خصوصی، این پیام خودکار خوانده نمی‌شود. فقط اگر همین پیام را تأیید می‌کنی، دکمه زیر را بزن."
                : promotional
                    ? "این پیام احتمالاً تبلیغاتی است. می‌خواهی خوانده شود یا فرستنده مسدود شود؟"
                    : "برای حفظ آرامش، پیامک با صدا خوانده نشد. برای شنیدن آن اجازه بده.";
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SMS_APPROVAL_CHANNEL)
                .setSmallIcon(context.getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(detail)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(detail))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .addAction(0, sensitive ? "فقط همین پیام را بخوان" : "بخوان", readPending);
        if (promotional && !sensitive) builder.addAction(0, "مسدود کن", blockPending);
        manager.notify(id, builder.build());
    }

    // Sender lookup and risk checks run on-device. SMS announcements bypass Refigho's remote TTS endpoint.
    private String detectSmsRisk(String body) {
        if (body == null || body.trim().isEmpty()) return "";
        String text = body.toLowerCase();
        boolean hasLink = text.matches("(?s).*(https?://|www\\\\.).*");
        if (!hasLink) return "";
        boolean shortLink = text.matches("(?s).*(bit\\\\.ly|tinyurl\\\\.com|t\\\\.co|is\\\\.gd|cutt\\\\.ly|rb\\\\.gy|ow\\\\.ly|goo\\\\.gl)/.*");
        boolean punycode = text.contains("xn--");
        boolean rawIp = text.matches("(?s).*https?://(?:[0-9]{1,3}\\\\.){3}[0-9]{1,3}.*");
        boolean urgent = text.matches("(?s).*(مسدود|قطع می\\\\شود|جایزه|برنده شدید|فوری|تایید حساب|تأیید حساب|کد فعال\\\\سازی|پرداخت ناموفق|حساب شما).*");
        if (punycode || rawIp || (shortLink && urgent)) {
            return "هشدار امنیتی: این پیامک دارای لینک مشکوک است؛ روی لینک آن نزنید";
        }
        if (shortLink) {
            return "احتیاط امنیتی: لینک کوتاه‌شده در پیامک دریافت شده؛ پیش از باز کردن، فرستنده را بررسی کنید";
        }
        if (urgent) {
            return "احتیاط امنیتی: پیامک دارای لینک و متن فوری یا مالی است؛ پیش از باز کردن لینک، صحت آن را بررسی کنید";
        }
        return "احتیاط امنیتی: این پیامک دارای لینک است؛ اعتبار لینک تأیید نشده و پیش از باز کردن آن، فرستنده و نشانی را بررسی کنید";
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
