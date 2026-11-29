package com.refigho.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

public class SmsApprovalReceiver extends BroadcastReceiver {
    public static final String ACTION_READ = "com.refigho.app.action.READ_SMS";
    public static final String ACTION_BLOCK = "com.refigho.app.action.BLOCK_SMS";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        SharedPreferences prefs = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String sender = intent.getStringExtra("refigho_sms_sender");
        String senderName = intent.getStringExtra("refigho_sms_name");
        if (ACTION_BLOCK.equals(intent.getAction())) {
            addBlockedSender(prefs, sender);
            addBlockedSender(prefs, senderName);
            return;
        }
        if (!ACTION_READ.equals(intent.getAction())) return;
        if (!prefs.getBoolean("announce_sms_enabled", true)) return;
        String body = intent.getStringExtra("refigho_sms_body");
        if (body == null || body.trim().isEmpty()) return;
        // Bank/OTP content is permitted only after the user explicitly taps this exact message's action.
        boolean sensitive = intent.getBooleanExtra("refigho_sms_sensitive", false);
        if (sensitive) {
            if (SmsAnnouncementPolicy.isSenderExplicitlyBlocked(context, sender, senderName)) return;
        } else if (!SmsAnnouncementPolicy.shouldAnnounce(context, sender, senderName, body)) {
            return;
        }
        boolean isMale = intent.getBooleanExtra("refigho_sms_male", false);
        String voice = intent.getStringExtra("refigho_sms_voice");
        String spoken = SmsAnnouncementPolicy.buildSpokenAnnouncement(
                context, senderName, body, "پیامک جدید");
        CallAnnouncerService.announcePrivate(context.getApplicationContext(),
                "پیامک با اجازه شما", spoken, voice, isMale, 1);
    }

    private static void addBlockedSender(SharedPreferences prefs, String value) {
        if (value == null || value.trim().isEmpty()) return;
        String current = prefs.getString("sms_blocked_senders_auto", "");
        for (String item : current.split("[\\n,;]+")) {
            if (item.trim().equalsIgnoreCase(value.trim())) return;
        }
        String updated = current.isEmpty() ? value.trim() : current + "\n" + value.trim();
        prefs.edit().putString("sms_blocked_senders_auto", updated).apply();
    }
}
