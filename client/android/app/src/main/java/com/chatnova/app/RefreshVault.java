package com.chatnova.app;

import android.content.Context;
import org.json.JSONObject;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// The push service can inspect the owner while NativeSession writes or clears
// the same AtomicFile. Use the same monitor as CallAlerts for both operations.
// Only remembered sessions write to disk. The key never leaves Android Keystore.
final class RefreshVault {
    private static final String ALIAS = "chatnova.mobile.v1";
    private static final int IV_SIZE = 12;
    private static String transientToken, transientOwner;
    private final AtomicFile file;
    private final Context app;
    private final byte[] context;

    RefreshVault(Context app, String origin) {
        this.app = app.getApplicationContext();
        file = new AtomicFile(new File(app.getNoBackupFilesDir(), "session.v1"));
        context = origin.getBytes(StandardCharsets.UTF_8);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    // Old installations stored a raw refresh value. Upgrade it on successful rotation.
    String read() throws Exception {
        synchronized (CallAlerts.class) {
            String value = record();
            return value != null && value.startsWith("{") ? new JSONObject(value).getString("refresh") : value;
        }
    }

    String cacheOwner() throws Exception {
        synchronized (CallAlerts.class) {
            if (transientToken != null) return transientOwner;
            String value = record();
            return value != null && value.startsWith("{") ? new JSONObject(value).optString("owner", "") : "";
        }
    }

    private String record() throws Exception {
        if (transientToken != null) return transientToken;
        byte[] bytes;
        try { bytes = file.readFully(); }
        catch (java.io.FileNotFoundException missing) { return null; }
        if (bytes.length <= IV_SIZE + 16) { clear(); return null; }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        try {
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Arrays.copyOf(bytes, IV_SIZE)));
            cipher.updateAAD(context);
            return new String(cipher.doFinal(bytes, IV_SIZE, bytes.length - IV_SIZE), StandardCharsets.UTF_8);
        } catch (javax.crypto.AEADBadTagException | android.security.keystore.KeyPermanentlyInvalidatedException e) {
            clear();
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            store.deleteEntry(ALIAS);
            return null;
        }
    }

    void save(String token, boolean persistent, String owner) throws Exception {
        synchronized (CallAlerts.class) {
            if (!persistent) {
                file.delete();
                transientOwner = owner;
                transientToken = token;
                return;
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            cipher.updateAAD(context);
            byte[] iv = cipher.getIV();
            if (iv.length != IV_SIZE) throw new IllegalStateException("Unexpected IV size");
            String value = new JSONObject().put("owner", owner).put("refresh", token).toString();
            byte[] data = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            FileOutputStream stream = file.startWrite();
            try {
                stream.write(iv);
                stream.write(data);
                file.finishWrite(stream);
                transientToken = null;
            } catch (Exception error) {
                file.failWrite(stream);
                throw error;
            }
        }
    }

    void clear() {
        synchronized (CallAlerts.class) {
            transientOwner = null;
            transientToken = null;
            file.delete();
            CallAlerts.clear(app);
        }
    }
}
