package com.chatnova.app;

import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "NativeSession")
public final class NativeSession extends Plugin {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String origin;
    private RefreshVault vault;

    @Override public void load() {
        origin = getConfig().getString("origin", "");
        vault = new RefreshVault(getContext(), origin);
    }

    @PluginMethod public void settings(PluginCall call) {
        call.resolve(new JSObject().put("push", BuildConfig.FIREBASE_CONFIGURED)
            .put("alertsAllowed", getContext().getSystemService(android.app.NotificationManager.class)
                .areNotificationsEnabled()));
    }

    @PluginMethod public void cacheOwner(PluginCall call) {
        worker.execute(() -> {
            try {
                call.resolve(new JSObject().put("id", vault.cacheOwner()));
            } catch (Exception ignored) {
                call.resolve(new JSObject().put("id", ""));
            }
        });
    }

    @PluginMethod public void clear(PluginCall call) {
        worker.execute(() -> {
            vault.clear();
            getContext().getSystemService(android.app.NotificationManager.class).cancelAll();
            call.resolve();
        });
    }

    @PluginMethod public void request(PluginCall call) {
        worker.execute(() -> {
            try {
                exchange(call, call.getString("action", ""), call.getObject("body", new JSObject()));
            } catch (Exception e) {
                call.reject("Could not update the Android session. Check your connection and try again.");
            }
        });
    }

    private void exchange(PluginCall call, String action, JSObject input) throws Exception {
        JSONObject body = new JSONObject();
        switch (action) {
            case "login":
                body.put("email", input.getString("email")).put("password", input.getString("password"));
                body.put("rememberMe", input.optBoolean("rememberMe"));
                break;
            case "google/begin": break;
            case "google":
                body.put("credential", input.getString("credential")).put("rememberMe", input.optBoolean("rememberMe"));
                break;
            case "refresh":
            case "logout":
                String refresh = vault.read();
                if (refresh == null) {
                    call.resolve(new JSObject().put("status", action.equals("logout") ? 204 : 401));
                    return;
                }
                body.put("refreshToken", refresh);
                break;
            default: call.reject("Unsupported session action."); return;
        }

        // The caller cannot select a host, path or redirect for the refresh token.
        HttpsURLConnection connection = (HttpsURLConnection) new URL(origin + "/api/auth/mobile/" + action).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("X-ChatNOVA-Android", "1");
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status == 204 && action.equals("logout")) {
                vault.clear();
                clearGoogle();
                call.resolve(new JSObject().put("status", 204));
                return;
            }
            if (status == 401 && action.equals("refresh")) vault.clear();
            if (status != 200 && (status < 400 || status > 599)) throw new IllegalStateException();
            JSONObject result;
            try (InputStream in = status == 200 ? connection.getInputStream() : connection.getErrorStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                int n;
                while (in != null && (n = in.read(buffer)) != -1) {
                    if (bytes.size() + n > 262144) throw new IllegalStateException();
                    bytes.write(buffer, 0, n);
                }
                result = bytes.size() == 0 ? new JSONObject() : new JSONObject(bytes.toString("UTF-8"));
            }
            JSObject data = new JSObject();
            if (status != 200) {
                data.put("message", result.optString("message", "Please try again."));
            } else if (action.equals("google/begin")) {
                data.put("clientId", result.getString("clientId")).put("nonce", result.getString("nonce"));
            } else {
                data.put("userId", result.getString("userId")).put("token", result.getString("token"))
                    .put("expiresInMs", result.getLong("expiresInMs"));
                if (result.has("user")) data.put("user", result.getJSONObject("user"));
                vault.save(result.getString("refreshToken"), result.getBoolean("persistent"), result.getString("userId"));
            }
            call.resolve(new JSObject().put("status", status).put("data", data));
        } finally {
            connection.disconnect();
        }
    }

    @PluginMethod public void google(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(call.getString("clientId"))
                    .setNonce(call.getString("nonce")).build();
                GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
                CredentialManager.create(getActivity()).getCredentialAsync(getActivity(), request, new CancellationSignal(),
                    ContextCompat.getMainExecutor(getContext()), new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override public void onResult(GetCredentialResponse response) {
                            try {
                                GoogleIdTokenCredential identity = GoogleIdTokenCredential.createFrom(response.getCredential().getData());
                                call.resolve(new JSObject().put("credential", identity.getIdToken()));
                            } catch (Exception e) { call.reject("Google could not verify this account."); }
                        }
                        @Override public void onError(GetCredentialException e) {
                            call.reject("Google sign-in did not finish. Try again or use email.");
                        }
                    });
            } catch (Exception e) { call.reject("Google sign-in is unavailable."); }
        });
    }

    private void clearGoogle() {
        try {
            CredentialManager.create(getContext()).clearCredentialStateAsync(new ClearCredentialStateRequest(),
                new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override public void onResult(Void ignored) {}
                    @Override public void onError(ClearCredentialException ignored) {}
                });
        } catch (Exception ignored) { /* Logout has already revoked the session. */ }
    }
}
