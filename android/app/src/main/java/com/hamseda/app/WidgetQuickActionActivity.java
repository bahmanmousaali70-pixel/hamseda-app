package com.refigho.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.text.InputType;
import android.widget.EditText;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

public class WidgetQuickActionActivity extends Activity {
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String action = getIntent() == null ? "" : getIntent().getStringExtra("action");
        if ("add".equals(action)) {
            showShoppingEntry();
        } else if ("sync".equals(action)) {
            sharePairingCode();
        } else {
            finish();
        }
    }

    private void showShoppingEntry() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setHint("مثلاً: شیر، نان، تخم‌مرغ");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setPadding(28, 18, 28, 18);

        new AlertDialog.Builder(this)
                .setTitle("افزودن به لیست خرید رفیقو")
                .setMessage("نام یک یا چند کالا را با ویرگول جدا کن.")
                .setView(input)
                .setNegativeButton("انصراف", (dialog, which) -> finish())
                .setPositiveButton("ثبت خرید", (dialog, which) -> {
                    String raw = input.getText() == null ? "" : input.getText().toString().trim();
                    if (raw.isEmpty()) {
                        Toast.makeText(this, "نام کالا را وارد کن.", Toast.LENGTH_SHORT).show();
                        finish();
                        return;
                    }
                    saveShoppingItems(raw);
                    Toast.makeText(this, "درخواست خرید ذخیره شد؛ با بازشدن رفیقو به لیست خرید افزوده و همگام می‌شود.", Toast.LENGTH_LONG).show();
                    finish();
                })
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private void saveShoppingItems(String raw) {
        SharedPreferences prefs = getSharedPreferences("refigho_widget_media", Context.MODE_PRIVATE);
        JSONArray items;
        try { items = new JSONArray(prefs.getString("pending_shopping_items", "[]")); }
        catch (Exception ignored) { items = new JSONArray(); }
        String[] names = raw.split("[,،\\n]+");
        for (String name : names) {
            String title = name.trim();
            if (title.isEmpty()) continue;
            JSONObject item = new JSONObject();
            try {
                item.put("title", title);
                item.put("category", "grocery");
                item.put("quantity", 1);
                items.put(item);
            } catch (Exception ignored) {}
        }
        prefs.edit()
                .putString("pending_shopping_items", items.toString())
                .putString("last_widget_action", "خرید در ویجت ذخیره شد")
                .apply();
        RefighoWidgetProvider.refreshAll(this);
    }

    private void sharePairingCode() {
        String spaceId = getSharedPreferences("refigho_widget_pairing", Context.MODE_PRIVATE)
                .getString("space_id", "");
        if (spaceId == null || spaceId.trim().isEmpty()) {
            new AlertDialog.Builder(this)
                    .setTitle("اشتراک‌گذاری رفیقو")
                    .setMessage("کد اتصال فضای مشترک هنوز آماده نیست. یک‌بار همگام‌سازی ابری را در رفیقو فعال کن؛ بعد از آن اشتراک‌گذاری از همین ویجت انجام می‌شود.")
                    .setPositiveButton("متوجه شدم", (dialog, which) -> finish())
                    .setOnCancelListener(dialog -> finish())
                    .show();
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_SUBJECT, "اتصال به فضای مشترک رفیقو");
        send.putExtra(Intent.EXTRA_TEXT, "برای اتصال گوشی دوم به فضای مشترک رفیقو، این کد را در بخش همگام‌سازی وارد کن:\n" + spaceId);
        startActivity(Intent.createChooser(send, "اشتراک کد اتصال رفیقو"));
        finish();
    }
}
