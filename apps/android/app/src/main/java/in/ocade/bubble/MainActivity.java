package in.ocade.bubble;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** The only screen: pair this phone with an ocade.in account and turn the OCADE service on. */
public final class MainActivity extends Activity {
    private TextView status;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Test builds accept a device token from the cloud test runner; release builds never do.
        String ciToken = getIntent().getStringExtra("ci_token");
        if (BuildConfig.DEBUG && ciToken != null) {
            Store.saveToken(this, ciToken);
            finish();
            return;
        }
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(56, 120, 56, 56);
        page.setBackgroundColor(0xFF0B0D14);
        TextView title = text("OCADE", 30);
        page.addView(title);
        status = text("", 16);
        page.addView(status);
        EditText code = new EditText(this);
        code.setHint("Pairing code from ocade.in");
        code.setTextColor(Color.WHITE);
        code.setHintTextColor(0xFF9AA3C4);
        code.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        page.addView(code);
        page.addView(button("Connect to my account", v -> connect()));
        page.addView(button("Pair with a code instead", v -> pair(code.getText().toString())));
        page.addView(button("Turn on OCADE in Accessibility", v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))));
        page.addView(button("Open ocade.in", v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://ocade.in/app")))));
        setContentView(page);
        redeem(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        redeem(intent);
    }

    /** ocade://connect?c=CLAIM from the Connect button on ocade.in, opened on this phone. */
    private void redeem(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"ocade".equals(data.getScheme()) || !"connect".equals(data.getHost())) return;
        String claim = data.getQueryParameter("c");
        if (claim == null) return;
        background(() -> {
            JSONObject body = describe().put("claim", claim);
            Store.saveToken(this, Api.call("link-redeem", body, null).getString("token"));
            return "Connected to your account.";
        });
    }

    /** Opens ocade.in, where the signed-in browser approves this phone, then waits for the approval. */
    private void connect() {
        background(() -> {
            JSONObject start = Api.call("link-start", describe(), null);
            String token = start.getString("token");
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://ocade.in/app#/connect/" + start.getString("claim"))));
            for (int i = 0; i < 300; i++) {
                Thread.sleep(2000);
                if (Api.call("link-status", new JSONObject(), token).optBoolean("paired")) {
                    Store.saveToken(this, token);
                    return "Connected to your account.";
                }
            }
            return "Not connected yet. Try again.";
        });
    }

    private JSONObject describe() throws org.json.JSONException {
        return new JSONObject().put("name", Build.MANUFACTURER + " " + Build.MODEL).put("platform", "android");
    }

    private interface Job { String run() throws Exception; }

    private void background(Job job) {
        status.setText("Connecting…");
        new Thread(() -> {
            String message;
            try {
                message = job.run();
            } catch (Api.Error e) {
                message = e.code.equals("link_expired") ? "That link has expired. Try again." : "Connecting failed: " + e.code;
            } catch (Exception e) {
                message = "Connecting failed.";
            }
            String shown = message;
            runOnUiThread(() -> {
                status.setText(shown);
                onResume();
            });
        }).start();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (status == null) return;
        String enabled = Settings.Secure.getString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        boolean on = enabled != null && enabled.contains(getPackageName());
        boolean paired = !Store.token(this).isEmpty();
        status.setText((paired ? "✓ Paired with ocade.in" : "1. Tap Connect to my account, or Connect a device on ocade.in.")
            + "\n" + (on ? "✓ OCADE is on. Send tasks from ocade.in." : "2. Turn on OCADE in Accessibility settings.")
            + "\n\nThe OCADE bubble appears only while a task runs. Tap it, then Stop, to end a task at any time.");
    }

    private TextView text(String value, int size) {
        TextView v = new TextView(this);
        v.setText(value);
        v.setTextSize(size);
        v.setTextColor(Color.WHITE);
        v.setPadding(0, 0, 0, 32);
        v.setGravity(Gravity.START);
        return v;
    }

    private Button button(String label, android.view.View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(click);
        return b;
    }

    private void pair(String code) {
        String clean = code.trim().toUpperCase();
        new Thread(() -> {
            String message;
            try {
                JSONObject body = new JSONObject().put("code", clean).put("name", Build.MANUFACTURER + " " + Build.MODEL).put("platform", "android");
                Store.saveToken(this, Api.call("pair", body, null).getString("token"));
                message = "Paired.";
            } catch (Api.Error e) {
                message = e.code.equals("code_expired") ? "That code has expired. Get a new one." : "Pairing failed: " + e.code;
            } catch (Exception e) {
                message = "Pairing failed.";
            }
            String shown = message;
            runOnUiThread(() -> {
                status.setText(shown);
                onResume();
            });
        }).start();
    }
}
