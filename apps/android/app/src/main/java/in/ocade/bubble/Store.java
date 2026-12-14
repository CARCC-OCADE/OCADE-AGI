package in.ocade.bubble;

import android.content.Context;
import android.content.SharedPreferences;

/** The device token from pairing, kept in this app's private storage. */
final class Store {
    private Store() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("ocade", Context.MODE_PRIVATE);
    }

    static String token(Context context) {
        return prefs(context).getString("token", "");
    }

    static void saveToken(Context context, String token) {
        prefs(context).edit().putString("token", token).apply();
    }
}
