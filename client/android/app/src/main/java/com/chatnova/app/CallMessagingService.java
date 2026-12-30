package com.chatnova.app;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

// Keep the stock registration, token rotation and ordinary alert paths.
public final class CallMessagingService extends MessagingService {
    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        String event = message.getData().get("event");
        if ("ring_end_v1".equals(event)) {
            CallAlerts.end(this, message.getData().get("callId"));
        } else if ("ring_v1".equals(event)) {
            CallAlerts.show(this, message.getData(), message.getSentTime(), message.getTtl());
        } else super.onMessageReceived(message);
    }
}
