package in.ocade.bubble;

import android.content.Context;
import android.content.SharedPreferences;

/** This phone's connection to the account, kept in this app's private storage. */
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

    /** The person chose to go on without phone control; the web app opens directly from then on. */
    static boolean setupLater(Context context) {
        return prefs(context).getBoolean("setup_later", false);
    }

    static void setSetupLater(Context context) {
        prefs(context).edit().putBoolean("setup_later", true).apply();
    }

    static boolean asked(Context context) {
        return prefs(context).getBoolean("asked_notifications", false);
    }

    static void setAsked(Context context) {
        prefs(context).edit().putBoolean("asked_notifications", true).apply();
    }

    /** Where a running task has got to, so it goes on after a restart. Null clears it. On the disk when this returns: Android may end the app at any moment. */
    static void saveProgress(Context context, String task, String contents) {
        SharedPreferences.Editor edit = context.getSharedPreferences("progress", Context.MODE_PRIVATE).edit();
        (contents == null ? edit.remove(task) : edit.putString(task, contents)).commit();
    }

    /** How a task ended, until the server has been told. Null clears it. */
    static void saveOutcome(Context context, String task, String outcome) {
        saveProgress(context, "end-" + task, outcome);
    }

    static String outcome(Context context, String task) {
        return progress(context, "end-" + task);
    }

    static String progress(Context context, String task) {
        return context.getSharedPreferences("progress", Context.MODE_PRIVATE).getString(task, null);
    }
}
