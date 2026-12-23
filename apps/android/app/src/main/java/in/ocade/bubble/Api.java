package in.ocade.bubble;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** HTTPS calls to the ocade-app function, the same routes the PC Companion uses. */
final class Api {
    /** Test builds can point at a local server (BuildConfig.API); release builds always use OCADE's. */
    static final String BASE = BuildConfig.API;

    static final class Error extends Exception {
        final int status;
        final String code;

        Error(int status, String code) {
            super(status + " " + code);
            this.status = status;
            this.code = code;
        }
    }

    private Api() {}

    static JSONObject call(String route, JSONObject body, String token) throws Error {
        HttpURLConnection http = null;
        try {
            http = (HttpURLConnection) new URL(BASE + route).openConnection();
            http.setConnectTimeout(20_000);
            http.setReadTimeout(180_000);
            http.setRequestMethod("POST");
            http.setDoOutput(true);
            http.setRequestProperty("Content-Type", "application/json");
            if (token != null && !token.isEmpty()) http.setRequestProperty("Authorization", "Bearer " + token);
            try (OutputStream out = http.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = http.getResponseCode();
            String text = read(status < 400 ? http.getInputStream() : http.getErrorStream());
            JSONObject json = text.isEmpty() ? new JSONObject() : new JSONObject(text);
            if (status >= 400) throw new Error(status, json.optString("error", "error"));
            return json;
        } catch (IOException | JSONException e) {
            throw new Error(0, "network");
        } finally {
            if (http != null) http.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
        return buf.toString("UTF-8");
    }
}
