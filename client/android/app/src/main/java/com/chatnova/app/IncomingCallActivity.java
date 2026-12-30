package com.chatnova.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.JSObject;

// Not exported. Only pending intents created by this application may set a
// choice. A locked screen never displays the inbox or grants microphone access.
public final class IncomingCallActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String callId;
    private TextView status;
    private boolean deciding;
    private long expiresAt;
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            long left = expiresAt - System.currentTimeMillis();
            if (left <= 0 || !CallAlerts.ringing(IncomingCallActivity.this, callId)) {
                finish();
                return;
            }
            status.setText(deciding ? "Unlock to continue" : "Ringing  ·  " + (left + 999) / 1000 + " s");
            handler.postDelayed(this, Math.min(1000, left));
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        present(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        present(intent);
    }

    private int dp(int size) { return Math.round(size * getResources().getDisplayMetrics().density); }
    private TextView label(String text, int size, int color) {
        TextView v = new TextView(this);
        v.setGravity(Gravity.CENTER);
        v.setText(text);
        v.setTextSize(size);
        v.setTextColor(color);
        v.setPadding(0, dp(6), 0, dp(6));
        return v;
    }

    private void button(LinearLayout row, String label, String choice, int color) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextSize(16);
        button.setTextColor(Color.WHITE);
        GradientDrawable surface = new GradientDrawable();
        surface.setColor(color);
        surface.setCornerRadius(dp(32));
        button.setBackground(surface);
        button.setOnClickListener(v -> decide(choice));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(58), 1);
        params.setMargins(dp(6), dp(8), dp(6), dp(8));
        row.addView(button, params);
    }

    private void present(Intent intent) {
        handler.removeCallbacks(tick);
        deciding = false;
        callId = intent.getStringExtra("id");
        JSObject item = CallAlerts.read(this);
        if (callId == null || !callId.equals(item.optString("id")) || !"show".equals(item.optString("choice"))) {
            finish(); return;
        }
        expiresAt = item.optLong("expiresAt");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(18), dp(20), dp(18), dp(22));
        root.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { 0xff0c5345, 0xff072623, 0xff061c1c }));
        TextView brand = label("ChatNOVA", 19, 0xffccf7e8);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        root.addView(brand);
        root.addView(new View(this), new LinearLayout.LayoutParams(1, 0, 1));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.nova);
        logo.setPadding(dp(19), dp(19), dp(19), dp(19));
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(0xff08765d);
        circle.setStroke(dp(2), 0xff67ccad);
        logo.setBackground(circle);
        root.addView(logo, dp(92), dp(92));
        TextView kind = label("video".equals(item.optString("media")) ? "Incoming video call" : "Incoming voice call", 26, Color.WHITE);
        kind.setPadding(0, dp(22), 0, dp(4));
        root.addView(kind);
        status = label("", 15, 0xffa1dacd);
        root.addView(status);
        root.addView(new View(this), new LinearLayout.LayoutParams(1, 0, 1));
        LinearLayout actions = new LinearLayout(this);
        button(actions, "Decline", "decline", 0xffbd3548);
        button(actions, "Accept", "accept", 0xff08785b);
        root.addView(actions, -1, -2);
        setContentView(root);
        handler.post(tick);
        String action = intent.getStringExtra("action");
        if ("accept".equals(action) || "decline".equals(action)) root.post(() -> decide(action));
    }

    private void decide(String choice) {
        if (deciding || isFinishing()) return;
        deciding = true;
        String expected = callId;
        KeyguardManager lock = getSystemService(KeyguardManager.class);
        if (Build.VERSION.SDK_INT >= 26 && lock.isKeyguardLocked()) {
            lock.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { submit(expected, choice); }
                @Override public void onDismissCancelled() { deciding = false; }
                @Override public void onDismissError() { deciding = false; }
            });
        } else submit(expected, choice);
    }

    private void submit(String expected, String choice) {
        if (isDestroyed() || !expected.equals(callId)) return;
        if (CallAlerts.choose(this, expected, choice)) {
            startActivity(new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }

    @Override protected void onDestroy() {
        handler.removeCallbacks(tick);
        super.onDestroy();
    }
}
