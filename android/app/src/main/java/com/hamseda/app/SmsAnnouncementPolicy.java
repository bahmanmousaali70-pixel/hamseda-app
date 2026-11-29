package com.refigho.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Local, offline policy shared by the SMS broadcast and notification paths. */
public final class SmsAnnouncementPolicy {
    private static final Pattern URL_PATTERN = Pattern.compile(
            "(?i)(?:https?://(?:www\\.)?((?:[a-z0-9-]+\\.)+[a-z]{2,14})(?::\\d{2,5})?(?:[/?#][^\\s\"'<>)}\\]،؛]*)?|(?:www\\.)?((?:[a-z0-9-]+\\.)+(?:ir|com|net|org|io|app|co|me|info|biz|tv|cc|dev|ai|news|shop|online|site|store|xyz|ly|gl|gg|link|uk|de|fr|us|edu|gov|ac)(?:\\.[a-z]{2,4})?)(?::\\d{2,5})?(?:[/?#][^\\s\"'<>)}\\]،؛]*)?)"
    );

    private static final Pattern HAS_LETTER_PATTERN = Pattern.compile(
            ".*[A-Za-z\\u0621-\\u064A\\u067E\\u0686\\u0698\\u06AF\\u06A9\\u06CC].*",
            Pattern.DOTALL
    );

    private SmsAnnouncementPolicy() {}

    public static boolean shouldAnnounce(Context context, String sender, String alternateSender, String body) {
        SharedPreferences p = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        if (!p.getBoolean("announce_sms_enabled", true)) return false;
        long quietUntil = p.getLong("sms_quiet_until", 0L);
        if (quietUntil > System.currentTimeMillis()) return false;

        String s = normalize(sender);
        String a = normalize(alternateSender);
        String b = normalize(body);
        String blocked = p.getString("sms_blocked_senders", "");
        if (containsEntry(blocked, s) || containsEntry(blocked, a)) return false;
        if (containsAny(b, p.getString("sms_blocked_keywords", ""))) return false;
        // Financial and OTP messages are always excluded from spoken announcements.
        // This hard privacy guard cannot be disabled by the promotional/important-sender settings.
        if (isBankOrFinancialSms(s + " " + a, b)) return false;
        String important = p.getString("sms_important_senders", "");
        if (containsEntry(important, s) || containsEntry(important, a)) return true;
        if (p.getBoolean("sms_filter_operator_promotions", true) && isOperatorPromotion(s + " " + a, b)) return false;
        return true;
    }

    /**
     * Returns true when sender only contains phone digits, shortcode digits, symbols,
     * or an unnamed placeholder rather than a saved contact or brand name.
     */
    public static boolean isNumericOrShortcodeSender(String sender) {
        if (sender == null) return true;
        String clean = sender
                .replaceAll("[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", "")
                .trim();
        if (clean.isEmpty() || "فرستنده ناشناس".equals(clean) || "ناشناس".equals(clean)) {
            return true;
        }
        if (!HAS_LETTER_PATTERN.matcher(clean).matches()) {
            return true;
        }
        String asciiDigits = toAsciiDigits(clean).replaceAll("[\\s\\-()._+]", "");
        return asciiDigits.matches("^\\d{3,}$");
    }

    /**
     * Keeps only the clean website host for URLs in SMS text, omitting https://,
     * tracking parameters, query strings, paths, and extra link tokens.
     */
    public static String formatBodyUrlsOnlyDomain(String body) {
        if (body == null || body.trim().isEmpty()) return "";
        Matcher m = URL_PATTERN.matcher(body);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String host = m.group(1) != null ? m.group(1) : m.group(2);
            String cleanHost = host != null ? host.toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "") : "";
            String replacement = cleanHost.isEmpty() ? " لینک سایت " : (" سایت " + cleanHost + " ");
            m.appendReplacement(sb, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(sb);
        return sb.toString()
                .replaceAll("(?i)(?:لینک\\s*(?:سایت)?\\s*[:：]?\\s*)(سایت\\s+[a-z0-9.-]+)", "$1")
                .replaceAll("\\s+", " ")
                .trim();
    }

    public static String spokenBody(Context context, String body) {
        SharedPreferences p = context.getSharedPreferences("rmz_native_prefs", Context.MODE_PRIVATE);
        String clean = formatBodyUrlsOnlyDomain(body);
        if (clean.isEmpty()) return "";
        if (!p.getBoolean("sms_summarize", true)) return clean;
        if (clean.length() <= 150) return clean;
        int persianDot = clean.indexOf('。');
        int asciiDot = clean.indexOf('.');
        int end = -1;
        if (persianDot > 20 && persianDot <= 150) {
            end = persianDot;
        } else if (asciiDot > 20 && asciiDot <= 150 && asciiDot + 1 < clean.length() && clean.charAt(asciiDot + 1) == ' ') {
            end = asciiDot;
        }
        if (end > 20) return clean.substring(0, end + 1) + " ادامه پیام در اعلان موجود است.";
        return clean.substring(0, 147) + "...";
    }

    public static String buildSpokenAnnouncement(
            Context context,
            String resolvedSender,
            String body,
            String prefixLabel
    ) {
        String label = (prefixLabel != null && !prefixLabel.trim().isEmpty()) ? prefixLabel.trim() : "پیامک جدید";
        String finalBody = spokenBody(context, body);
        if (finalBody.isEmpty()) finalBody = "بدون متن";
        if (isNumericOrShortcodeSender(resolvedSender)) {
            return label + ": " + finalBody;
        }
        String spokenSender = FinglishPhoneticHelper.resolveSenderDisplayName(context, resolvedSender.trim());
        return label + " از طرف " + spokenSender + ". متن پیام: " + finalBody;
    }

    private static boolean isBankOrFinancialSms(String sender, String body) {
        String senderText = normalize(sender);
        String bodyText = normalize(body);
        if (senderText.isEmpty() && bodyText.isEmpty()) return false;

        boolean knownBankSender = containsAny(senderText,
                "بانک
bank
ملت
mellat
ملی
melli
bmi
صادرات
saderat
تجارت
tejarat
سپه
sepah
رفاه
refah
کشاورزی
bki
مسکن
maskan
سامان
saman
پارسیان
parsian
پاسارگاد
pasargad
اقتصاد نوین
enbank
آینده
ayandeh
سینا
sina
شهر
shahr
دی
day
کارآفرین
karafarin
سرمایه
sarmayeh
مهر ایران
qmb
رسالت
resalat
بلو
blu
blubank
ویپاد
wepod
شاپرک
shaparak
همراه کارت
آپ
724");

        boolean strongFinancialContent = containsAny(bodyText,
                "واریز
برداشت
مانده
موجودی
گردش حساب
تراکنش
کسر از حساب
واریز به حساب
برداشت از حساب
سقف تراکنش
مرز تراکنش
سقف کارت
سقف روزانه
کارت به کارت
رمز پویا
رمز دوم
رمز یکبار مصرف
رمز یک بار مصرف
cvv2
cvv
otp
شبا
ساتنا
پایا
حساب شماره
شماره حساب
مانده کارت
باقی مانده");

        if (knownBankSender) {
            return true;
        }
        // Even if the bank sends from a generic short code (e.g. 98..., 3000..., +98200...), protect balances/OTPs/limits.
        if (strongFinancialContent && containsAny(bodyText, "تومان
ریال
حساب
کارت
رمز
بانک
مانده
موجودی
تراکنش")) {
            return true;
        }
        return containsAny(bodyText, "رمز پویا
رمز دوم
رمز یکبار مصرف
رمز یک بار مصرف
cvv2
مانده حساب
موجودی حساب");
    }

    private static boolean isOperatorPromotion(String sender, String body) {
        String senderText = normalize(sender);
        String bodyText = normalize(body);
        boolean knownOperator = containsAny(senderText,
                "ایرانسل
irancell
mtn
mtn irancell
همراه اول
hamrah aval
mci
رایتل
rightel");
        if (!knownOperator || bodyText.isEmpty()) return false;

        // Preserve service/account notifications from telecom operators when bank filter didn't exclude them.
        if (containsAny(bodyText,
                "صورتحساب
بدهی
تمدید خودکار بسته
اتمام اعتبار بسته
شارژ اضطراری")) {
            return false;
        }
        return containsAny(bodyText,
                "پیشنهاد ویژه
جشنواره
تخفیف
هدیه رایگان
هدیه ویژه
برنده شدید
قرعه کشی
خرید بسته
بسته ارزان
همین حالا بخر
فرصت محدود
مشترک گرامی
پیشنهاد می کنیم
پیشنهاد می‌کنیم
فعال سازی هدیه
اینترنت رایگان");
    }

    private static boolean containsEntry(String list, String value) {
        if (value.isEmpty() || list == null) return false;
        for (String item : list.split("[\
,;]+")) {
            String token = normalize(item);
            if (!token.isEmpty() && (value.equals(token) || value.contains(token))) return true;
        }
        return false;
    }

    private static boolean containsAny(String text, String list) {
        if (text.isEmpty() || list == null) return false;
        for (String item : list.split("[\
,;]+")) {
            String token = normalize(item);
            if (!token.isEmpty() && text.contains(token)) return true;
        }
        return false;
    }

    private static String toAsciiDigits(String value) {
        if (value == null) return "";
        StringBuilder sb = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c >= '۰' && c <= '۹') sb.append((char) ('0' + (c - '۰')));
            else if (c >= '٠' && c <= '٩') sb.append((char) ('0' + (c - '٠')));
            else sb.append(c);
        }
        return sb.toString();
    }

    private static String normalize(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).trim()
                .replace('ي', 'ی').replace('ك', 'ک').replaceAll("\\s+", " ");
    }
}
