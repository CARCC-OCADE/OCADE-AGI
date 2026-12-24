package in.ocade.bubble;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;
import com.google.androidbrowserhelper.trusted.TwaLauncher;
import org.json.JSONObject;

/**
 * The one OCADE icon. It opens ocade.in/app full screen, in the browser's own engine: the screens update with the
 * website and Google sign-in works. Signing in there connects this phone; no code is shown or typed. When the control
 * part still needs a step, SetupActivity guides the person through it.
 */
public final class MainActivity extends Activity {
    static final Uri APP = Uri.parse("https://ocade.in/app");
    private TwaLauncher launcher;
    private boolean opened;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        opened = state != null;
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        opened = false;
        handle(intent);
    }

    private void handle(Intent intent) {
        // Test builds accept a device token from the test runner; release builds never do.
        String ciToken = intent.getStringExtra("ci_token");
        if (BuildConfig.DEBUG && ciToken != null) {
            Store.saveToken(this, ciToken);
            finish();
            return;
        }
        if (opened) {
            finish(); // back from the web app
            return;
        }
        Uri data = intent.getData();
        if (data != null && "ocade".equals(data.getScheme())) {
            opened = true;
            if ("connect".equals(data.getHost()) && data.getQueryParameter("c") != null) startActivity(new Intent(this, SetupActivity.class).putExtra("claim", data.getQueryParameter("c")));
            else startActivity(new Intent(this, SetupActivity.class));
            finish();
            return;
        }
        opened = true;
        if (Store.token(this).isEmpty()) connect();
        else if (!Setup.accessibility(this) && !Store.setupLater(this)) {
            startActivity(new Intent(this, SetupActivity.class));
            finish();
        } else open(APP);
    }

    /** First start: the web app opens on a link that joins this phone to the account the person signs in to. */
    private void connect() {
        new Thread(() -> {
            Uri page = APP;
            try {
                JSONObject start = Api.call("link-start", Connect.describe(), null);
                page = Uri.parse(APP + "#/connect/" + start.getString("claim"));
                Connect.waitFor(getApplicationContext(), start.getString("token"));
            } catch (Exception offline) {
                // The web app opens all the same and says that there is no internet; the next start tries again.
            }
            Uri target = page;
            runOnUiThread(() -> { if (!isDestroyed()) open(target); });
        }).start();
    }

    private void open(Uri page) {
        launcher = new TwaLauncher(this);
        try {
            launcher.launch(new TrustedWebActivityIntentBuilder(page), null, null, null);
        } catch (ActivityNotFoundException none) {
            Toast.makeText(this, "OCADE needs a web browser. Install or turn one on, then open OCADE again.", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launcher != null) finish();
    }

    @Override
    protected void onDestroy() {
        if (launcher != null) launcher.destroy();
        super.onDestroy();
    }
}
