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

@CapacitorPlugin(name = "MyketIap")
public class MyketIapPlugin extends Plugin {
    private IabHelper helper;
    private boolean ready = false;
    private boolean busy = false;
    private final Map<String, Purchase> ownedPurchases = new HashMap<>();

    @PluginMethod
    public synchronized void initialize(PluginCall call) {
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
                    call.reject("راه‌اندازی پرداخت مایکت ناموفق بود: " + safeMessage(result));
                }
            }
        });
    }

    @PluginMethod
    public synchronized void queryInventory(PluginCall call) {
        if (!ensureReady(call)) return;
        if (busy) { call.reject("عملیات پرداخت دیگری در حال اجراست."); return; }
        List<String> skus = readSkus(call);
        if (skus.isEmpty()) { call.reject("فهرست SKUها خالی است."); return; }
        busy = true;
        helper.queryInventoryAsync(true, skus, (result, inventory) -> {
            synchronized (MyketIapPlugin.this) {
                busy = false;
                if (result == null || !result.isSuccess() || inventory == null) {
                    call.reject("بازیابی خریدهای مایکت ناموفق بود: " + safeMessage(result));
                    return;
                }
                ownedPurchases.clear();
                JSArray purchases = new JSArray();
                for (String sku : skus) {
                    Purchase p = inventory.getPurchase(sku);
                    if (p != null) {
                        ownedPurchases.put(sku, p);
                        purchases.put(toJson(p));
                    }
                }
                JSObject out = new JSObject();
                out.put("purchases", purchases);
                out.put("success", true);
                call.resolve(out);
            }
        });
    }

    @PluginMethod
    public synchronized void purchase(PluginCall call) {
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
                    call.reject("خرید تکمیل نشد: " + safeMessage(result));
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
                    call.reject("مصرف خرید ناموفق بود: " + safeMessage(result));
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

    private String safeMessage(IabResult result) {
        return result == null ? "پاسخ خالی از فروشگاه" : result.getMessage();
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
