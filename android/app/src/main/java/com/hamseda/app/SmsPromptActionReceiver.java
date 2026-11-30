package com.refigho.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class SmsPromptActionReceiver extends BroadcastReceiver {
    public static final String ACTION_READ = "com.refigho.app.SMS_PROMPT_READ";
    public static final String ACTION_SKIP = "com.refigho.app.SMS_PROMPT_SKIP";
    public static final String ACTION_BLOCK = "com.refigho.app.SMS_PROMPT_BLOCK";
    private static final String CHANNEL_ID = "refigho_sms_choice";
    private static final String EXTRA_SENDER = "sms_sender";
    private static final String EXTRA_NAME = "sms_sender_name";
    private static final String EXTRA_BODY = "sms_body";
    private static final int NOTIFICATION_ID = 74120;

    public static void show(Context context, String sender, String senderName, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) return;

        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "انتخاب برای پیامک", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("انتخاب اینکه پیامک هنگام پخش ویدیو خوانده شود یا نه");
            manager.createNotificationChannel(channel);
        }

        PendingIntent read = actionIntent(context, ACTION_READ, sender, senderName, body);
        PendingIntent skip = actionIntent(context, ACTION_SKIP, sender, senderName, body);
        PendingIntent block = actionIntent(context, ACTION_BLOCK, sender, senderName, body);

        // Render the three choices in the compact notification itself. Standard Android
        // action buttons are often hidden until a notification is expanded (notably on
        // Android 12+ and several OEM skins), which made the prompt look like plain text.
        RemoteViews compactView = new RemoteViews(context.getPackageName(), R.layout.notification_sms_prompt);
        compactView.setTextViewText(R.id.sms_prompt_title, "رفیقو: پیام جدید داری");
        compactView.setOnClickPendingIntent(R.id.sms_prompt_read, read);
        compactView.setOnClickPendingIntent(R.id.sms_prompt_skip, skip);
        compactView.setOnClickPendingIntent(R.id.sms_prompt_block, block);

        RemoteViews expandedView = new RemoteViews(context.getPackageName(), R.layout.notification_sms_prompt);
        expandedView.setTextViewText(R.id.sms_prompt_title,
                "پیام جدید از " + (senderName == null || senderName.trim().isEmpty() ? "فرستنده ناشناس" : senderName));
        expandedView.setOnClickPendingIntent(R.id.sms_prompt_read, read);
        expandedView.setOnClickPendingIntent(R.id.sms_prompt_skip, skip);
        expandedView.setOnClickPendingIntent(R.id.sms_prompt_block, block);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_rmz)
                .setContentTitle("رفیقو: پیام جدید داری")
                .setContentText("ویدیو قطع نمی‌شود؛ یکی از گزینه‌ها را انتخاب کن")
                .setCustomContentView(compactView)
                .setCustomBigContentView(expandedView)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .addAction(0, "آره، بخون", read)
                .addAction(0, "نه، نخون", skip)
                .addAction(0, "مسدود کن", block);

        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build());
        } catch (SecurityException ignored) {
        }
    }

    private static PendingIntent actionIntent(Context context, String action,
                                               String sender, String senderName, String body) {
        Intent intent = new Intent(context, SmsPromptActionReceiver.class);
        intent.setAction(action);
        intent.putExtra(EXTRA_SENDER, sender);
        intent.putExtra(EXTRA_NAME, senderName);
        intent.putExtra(EXTRA_BODY, body);
        return PendingIntent.getBroadcast(context, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        String sender = intent.getStringExtra(EXTRA_SENDER);
        String name = intent.getStringExtra(EXTRA_NAME);
        String body = intent.getStringExtra(EXTRA_BODY);
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);

        if (ACTION_SKIP.equals(action)) return;

        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        if (ACTION_BLOCK.equals(action)) {
            String current = prefs.getString("sms_blocked_senders", "");
            String normalized = sender != null ? sender.trim() : "";
            if (!normalized.isEmpty()) {
                boolean exists = false;
                for (String item : current.split("[\\n,;]+")) {
                    if (item.trim().equalsIgnoreCase(normalized)) { exists = true; break; }
                }
                if (!exists) {
                    String updated = current.trim().isEmpty() ? normalized : current.trim() + "\n" + normalized;
                    prefs.edit().putString("sms_blocked_senders", updated).apply();
                }
            }
            return;
        }

        if (ACTION_READ.equals(action)) {
            if (body == null || body.trim().isEmpty()) {
                android.widget.Toast.makeText(context, "متن پیامک برای خواندن در دسترس نیست.", android.widget.Toast.LENGTH_LONG).show();
                return;
            }
            boolean fallbackMale = "male".equals(prefs.getString("default_voice_gender", "female"));
            String voiceName = CallAnnouncerService.resolveVoiceName(context, null, fallbackMale);
            boolean isMale = CallAnnouncerService.isMaleVoice(voiceName, fallbackMale);
            String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(
                    context, name, body, "پیامک جدید");
            if (spoken == null || spoken.trim().isEmpty()) {
                android.widget.Toast.makeText(context, "متن قابل خواندنی در پیامک پیدا نشد.", android.widget.Toast.LENGTH_LONG).show();
                return;
            }
            // Explicit user action starts the local-only speech path; the SMS body is never sent
            // to the remote TTS endpoint and the selected local voice/gender is preserved.
            CallAnnouncerService.announcePrivate(
                    context.getApplicationContext(), "رفیقو در حال خواندن پیامک", spoken, voiceName, isMale, 1);
        }
    }
}
