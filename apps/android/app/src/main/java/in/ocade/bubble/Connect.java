package in.ocade.bubble;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONException;
import org.json.JSONObject;

/** Joins this phone to the account that is signed in on ocade.in. */
final class Connect {
    private static volatile Thread waiting;

    private Connect() {}

    static JSONObject describe() throws JSONException {
        return new JSONObject().put("name", Build.MANUFACTURER + " " + Build.MODEL).put("platform", "android");
    }

    /** ocade://connect from the signed-in browser on this phone. */
    static void redeem(Context context, String claim, boolean sure) throws Api.Error, JSONException {
        Store.saveToken(context, Api.call("link-redeem", describe().put("claim", claim).put("confirm", sure), null).getString("token"));
    }

    /** Waits, up to ten minutes, for the person to sign in; then opens the setup steps. Only one wait runs at a time. */
    static void waitFor(Context context, String token) {
        Thread previous = waiting;
        if (previous != null) previous.interrupt();
        waiting = new Thread(() -> {
            try {
                for (int i = 0; i < 400; i++) {
                    Thread.sleep(1500);
                    try {
                        if (!Api.call("link-status", new JSONObject(), token).optBoolean("paired")) continue;
                    } catch (Api.Error e) {
                        if (e.status == 410) return; // expired: the next start makes a new link
                        continue;
                    }
                    Store.saveToken(context, token);
                    if (!Setup.accessibility(context)) context.startActivity(new Intent(context, SetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
            } catch (InterruptedException replaced) {
                Thread.currentThread().interrupt();
            }
        }, "ocade-connect");
        waiting.start();
    }
}
