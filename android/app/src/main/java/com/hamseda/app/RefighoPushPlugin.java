package com.refigho.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.List;

@CapacitorPlugin(name = "RefighoPush")
public class RefighoPushPlugin extends Plugin {
    @PluginMethod
    public void getToken(PluginCall call) {
        try {
            List<FirebaseApp> apps = FirebaseApp.getApps(getContext());
            if (apps == null || apps.isEmpty()) {
                call.reject(
                    "Firebase is not configured for this Android app. Add the matching android/app/google-services.json file and rebuild.",
                    "FIREBASE_NOT_CONFIGURED"
                );
                return;
            }

            FirebaseMessaging.getInstance(apps.get(0)).getToken()
                .addOnSuccessListener(token -> {
                    if (token == null || token.trim().isEmpty()) {
                        call.reject("Firebase returned an empty push token", "EMPTY_PUSH_TOKEN");
                        return;
                    }
                    com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
                    result.put("token", token);
                    call.resolve(result);
                })
                .addOnFailureListener(error ->
                    call.reject("Unable to obtain FCM token", "FCM_TOKEN_FAILED", error)
                );
        } catch (Exception error) {
            call.reject("Unable to initialize Firebase Messaging", "FIREBASE_INITIALIZATION_FAILED", error);
        }
    }
}
