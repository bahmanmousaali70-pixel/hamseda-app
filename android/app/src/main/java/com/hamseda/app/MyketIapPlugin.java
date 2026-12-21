package com.refigho.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import ir.myket.billingclient.IabHelper;
import ir.myket.billingclient.util.IabResult;
import ir.myket.billingclient.util.Inventory;
import ir.myket.billingclient.util.Purchase;
import ir.myket.billingclient.util.SkuDetails;

@CapacitorPlugin(name = "MyketIap")
public class MyketIapPlugin extends Plugin {
    private IabHelper helper;
    private boolean ready = false;
    private boolean busy = false;
    private final Map<String, Purchase> ownedPurchases = new HashMap<>();

    @PluginMethod
    public synchronized void initialize(PluginCall call) {
        if (!isMyketInstalled()) { call.reject("برای پرداخت درون‌برنامه‌ای، ابتدا برنامه مایکت را نصب کنید."); return; }
        if (busy) { call.reject("عملیات پرداخت دیگری در حال اجراست."); return; }
        if (ready && helper != null) { call.resolve(status(true, "ready")); return; }
        String key = BuildConfig.IAB_PUBLIC_KEY;
        if (key == null || key.trim().isEmpty()) {
            call.reject("کلید عمومی مایکت در تنظیمات ساخت نسخه تعریف نشده است.");
            return;
        }
        busy = true;
        helper = new IabHelper(getContext(), key);
        helper.enableDebugLogging(BuildConfig.DEBUG, "RefighoMyketIap");
        helper.startSetup(result -> {
            synchronized (MyketIapPlugin.this) {
                busy = false;
                if (result != null && result.isSuccess()) {
                    ready = true;
                    call.resolve(status(true, "ready"));
                } else {
                    ready = false;
                    call.reject("راه‌اندازی پرداخت مایکت ناموفق بود: " + friendlyMessage(result));
                }
            }
        });
    }

    @PluginMethod
    public synchronized void queryInventory(PluginCall call) {
        if (!isMyketInstalled()) { call.reject("برنامه مایکت روی این دستگاه نصب نیست."); return; }
        if (!ensureReady(call)) return;
        if (busy) { call.reject("عملیات پرداخت دیگری در حال اجراست."); return; }
        List<String> skus = readSkus(call);
        if (skus.isEmpty()) { call.reject("فهرست SKUها خالی است."); return; }
        busy = true;
        helper.queryInventoryAsync(true, skus, (result, inventory) -> {
            synchronized (MyketIapPlugin.this) {
                busy = false;
                if (result == null || !result.isSuccess() || inventory == null) {
                    call.reject("بازیابی خریدهای مایکت ناموفق بود: " + friendlyMessage(result));
                    return;
                }
                ownedPurchases.clear();
                JSArray purchases = new JSArray();
                JSArray skuDetails = new JSArray();
                for (String sku : skus) {
                    SkuDetails details = inventory.getSkuDetails(sku);
                    if (details != null) skuDetails.put(toJson(details));
                    Purchase p = inventory.getPurchase(sku);
                    if (p != null) {
                        ownedPurchases.put(sku, p);
                        purchases.put(toJson(p));
                    }
                }
                JSObject out = new JSObject();
                out.put("purchases", purchases);
                out.put("skuDetails", skuDetails);
                out.put("success", true);
                call.resolve(out);
            }
        });
    }

    @PluginMethod
    public synchronized void purchase(PluginCall call) {
        if (!isMyketInstalled()) { call.reject("برنامه مایکت روی این دستگاه نصب نیست؛ پرداخت خارجی اجرا نمی‌شود."); return; }
        if (!ensureReady(call)) return;
        if (busy) { call.reject("عملیات پرداخت دیگری در حال اجراست."); return; }
        String sku = call.getString("sku", "").trim();
        if (sku.isEmpty()) { call.reject("شناسه محصول (SKU) مشخص نشده است."); return; }
        String payload = call.getString("developerPayload", "");
        busy = true;
        helper.launchPurchaseFlow(getActivity(), sku, (result, purchase) -> {
            synchronized (MyketIapPlugin.this) {
                busy = false;
                if (result == null || !result.isSuccess() || purchase == null) {
                    call.reject("خرید تکمیل نشد: " + friendlyMessage(result));
                    return;
                }
                ownedPurchases.put(sku, purchase);
                JSObject out = toJson(purchase);
                out.put("success", true);
                call.resolve(out);
            }
        }, payload);
    }

    @PluginMethod
    public synchronized void consume(PluginCall call) {
        if (!isMyketInstalled()) { call.reject("برای تکمیل خرید، برنامه مایکت باید روی دستگاه نصب باشد."); return; }
        if (!ensureReady(call)) return;
        if (busy) { call.reject("عملیات پرداخت دیگری در حال اجراست."); return; }
        String sku = call.getString("sku", "").trim();
        Purchase purchase = ownedPurchases.get(sku);
        if (sku.isEmpty() || purchase == null) {
            call.reject("خرید مصرف‌نشده‌ای برای این SKU در حافظه وجود ندارد؛ ابتدا خریدها را بازیابی کنید.");
            return;
        }
        busy = true;
        helper.consumeAsync(purchase, (consumed, result) -> {
            synchronized (MyketIapPlugin.this) {
                busy = false;
                if (result == null || !result.isSuccess()) {
                    call.reject("مصرف خرید ناموفق بود: " + friendlyMessage(result));
                    return;
                }
                ownedPurchases.remove(sku);
                JSObject out = new JSObject();
                out.put("success", true);
                out.put("sku", sku);
                out.put("consumed", true);
                call.resolve(out);
            }
        });
    }

    private boolean ensureReady(PluginCall call) {
        if (!ready || helper == null) {
            call.reject("پرداخت مایکت هنوز راه‌اندازی نشده است.");
            return false;
        }
        return true;
    }

    private List<String> readSkus(PluginCall call) {
        List<String> values = new ArrayList<>();
        JSArray input = call.getArray("skus");
        if (input == null) return values;
        for (int i = 0; i < input.length(); i++) {
            try {
                String sku = input.getString(i);
                if (sku != null && !sku.trim().isEmpty() && !values.contains(sku.trim())) values.add(sku.trim());
            } catch (JSONException ignored) { }
        }
        return values;
    }

    private boolean isMyketInstalled() {
        try {
            getContext().getPackageManager().getApplicationInfo("ir.mservices.market", 0);
            return true;
        } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
            return false;
        }
    }

    private JSObject toJson(SkuDetails details) {
        JSObject out = new JSObject();
        out.put("sku", details.getSku());
        out.put("price", details.getPrice());
        out.put("title", details.getTitle());
        out.put("description", details.getDescription());
        return out;
    }

    private JSObject status(boolean success, String state) {
        JSObject out = new JSObject();
        out.put("success", success);
        out.put("state", state);
        return out;
    }

    private JSObject toJson(Purchase p) {
        JSObject out = new JSObject();
        out.put("sku", p.getSku());
        out.put("originalJson", p.getOriginalJson());
        out.put("signature", p.getSignature());
        out.put("developerPayload", p.getDeveloperPayload());
        return out;
    }

    // Raw Myket messages are English and meaningless to users (e.g.
    // "QuerySkuDetails(InApp): Error (response: 6:Error)"), so map the
    // response code to a clear Persian sentence and never show the raw text.
    private String friendlyMessage(IabResult result) {
        if (result == null) return "پاسخی از مایکت دریافت نشد؛ کمی بعد دوباره تلاش کنید.";
        switch (result.getResponse()) {
            case 1:
            case -1005:
                return "پرداخت لغو شد.";
            case 3:
            case -1009:
                return "پرداخت درون‌برنامه‌ای مایکت روی این دستگاه در دسترس نیست.";
            case 4:
                return "این محصول در مایکت پیدا نشد؛ ممکن است هنوز فعال یا منتشر نشده باشد.";
            case 5:
                return "تنظیمات پرداخت برنامه کامل نیست؛ لطفاً بعداً دوباره تلاش کنید.";
            case 6:
                return "مایکت نتوانست اطلاعات محصول را برگرداند؛ معمولاً یعنی محصول هنوز در پنل مایکت فعال نشده یا برنامه هنوز منتشر نشده است.";
            case 7:
                return "این محصول قبلاً خریداری شده است.";
            case 8:
                return "خرید مصرف‌نشده‌ای برای این محصول پیدا نشد.";
            case 9:
                return "پاسخ مایکت دیر رسید؛ اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.";
            case -1003:
                return "اعتبار رسید خرید تأیید نشد؛ پرداخت کامل نشده است.";
            default:
                return "ارتباط با مایکت کامل نشد؛ کمی بعد دوباره تلاش کنید.";
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (this) {
            if (helper != null) {
                helper.dispose();
                helper = null;
            }
            ready = false;
            busy = false;
            ownedPurchases.clear();
        }
        super.handleOnDestroy();
    }
}
