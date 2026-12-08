package com.refigho.app;

import android.app.Activity;
import android.app.DatePickerDialog;
import android.app.TimePickerDialog;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.text.InputType;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;

public class WidgetQuickActionActivity extends Activity {
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String action = getIntent() == null ? "" : getIntent().getStringExtra("action");
        if ("add".equals(action)) {
            showShoppingEntry();
        } else if ("sync".equals(action)) {
            sharePairingCode();
        } else if ("reminder".equals(action)) {
            showReminderEntry();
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

    private void showReminderEntry() {
        EditText titleInput = new EditText(this);
        titleInput.setSingleLine(true);
        titleInput.setHint("مثلاً: پرداخت قبض اینترنت");
        titleInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        titleInput.setPadding(24, 14, 24, 14);
        Calendar selected = Calendar.getInstance();
        selected.add(Calendar.MINUTE, 5);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        content.setPadding(pad, pad / 2, pad, 0);
        content.addView(titleInput);

        new AlertDialog.Builder(this)
                .setTitle("یادآور جدید رفیقو")
                .setMessage("عنوان یادآور را بنویس؛ سپس تاریخ و ساعت را انتخاب کن.")
                .setView(content)
                .setNegativeButton("انصراف", (dialog, which) -> finish())
                .setPositiveButton("انتخاب زمان", (dialog, which) -> {
                    String title = titleInput.getText() == null ? "" : titleInput.getText().toString().trim();
                    if (title.isEmpty()) {
                        Toast.makeText(this, "عنوان یادآور را وارد کن.", Toast.LENGTH_SHORT).show();
                        finish();
                        return;
                    }
                    pickReminderDateTime(title, selected);
                })
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private void pickReminderDateTime(String title, Calendar selected) {
        DatePickerDialog datePicker = new DatePickerDialog(this, (view, year, month, day) -> {
            selected.set(Calendar.YEAR, year);
            selected.set(Calendar.MONTH, month);
            selected.set(Calendar.DAY_OF_MONTH, day);
            new TimePickerDialog(this, (timeView, hour, minute) -> {
                selected.set(Calendar.HOUR_OF_DAY, hour);
                selected.set(Calendar.MINUTE, minute);
                selected.set(Calendar.SECOND, 0);
                selected.set(Calendar.MILLISECOND, 0);
                if (selected.getTimeInMillis() <= System.currentTimeMillis() + 5000L) {
                    Toast.makeText(this, "زمان یادآور باید در آینده باشد.", Toast.LENGTH_LONG).show();
                    finish();
                    return;
                }
                saveReminder(title, selected);
            }, selected.get(Calendar.HOUR_OF_DAY), selected.get(Calendar.MINUTE), true).show();
        }, selected.get(Calendar.YEAR), selected.get(Calendar.MONTH), selected.get(Calendar.DAY_OF_MONTH));
        datePicker.getDatePicker().setMinDate(System.currentTimeMillis() - 1000L);
        datePicker.show();
    }

    private void saveReminder(String title, Calendar when) {
        String id = "widget-reminder-" + System.currentTimeMillis();
        String dateKey = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(when.getTime());
        String time = new SimpleDateFormat("HH:mm", Locale.US).format(when.getTime());
        JSONObject reminder = new JSONObject();
        try {
            reminder.put("id", id);
            reminder.put("title", title);
            reminder.put("topic", "custom");
            reminder.put("customText", title);
            reminder.put("spokenText", title);
            reminder.put("time", time);
            reminder.put("dateKey", dateKey);
            reminder.put("days", "daily");
            reminder.put("enabled", true);
            reminder.put("voiceName", "Kore");
            reminder.put("voiceGender", "female");
            reminder.put("autoOpen", false);
        } catch (Exception error) {
            Toast.makeText(this, "ثبت یادآور انجام نشد.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        SharedPreferences prefs = getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        JSONArray nativeSchedules;
        JSONArray pending;
        try { nativeSchedules = new JSONArray(prefs.getString("schedules_json", "[]")); }
        catch (Exception ignored) { nativeSchedules = new JSONArray(); }
        try { pending = new JSONArray(prefs.getString("pending_widget_reminders", "[]")); }
        catch (Exception ignored) { pending = new JSONArray(); }
        nativeSchedules.put(reminder);
        pending.put(reminder);
        prefs.edit()
                .putString("schedules_json", nativeSchedules.toString())
                .putString("pending_widget_reminders", pending.toString())
                .putString("widget_next_reminder_id", id)
                .putString("widget_next_reminder_title", title)
                .putString("widget_next_reminder_time", dateKey + " · " + time)
                .apply();

        ScheduleAlarmHelper.rescheduleAll(this);
        RefighoWidgetProvider.refreshAll(this);
        Toast.makeText(this, "یادآور ثبت شد و اعلان آن برای زمان انتخابی تنظیم شد.", Toast.LENGTH_LONG).show();
        finish();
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
