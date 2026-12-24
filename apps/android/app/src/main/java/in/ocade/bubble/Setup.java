package in.ocade.bubble;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.security.advancedprotection.AdvancedProtectionManager;
import org.json.JSONException;
import org.json.JSONObject;

/** Which setup steps are done, and the settings page for each. Only reads: the person changes everything themselves. */
final class Setup {
    private Setup() {}

    static boolean accessibility(Context context) {
        String on = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        return on != null && on.contains(context.getPackageName() + "/");
    }

    /**
     * Android 13 and later hold Accessibility back for apps from outside the Play Store until the person allows it.
     * "allowed", "denied", or "" where this Android does not let an app read its own switch.
     */
    static String restricted(Context context) {
        if (Build.VERSION.SDK_INT < 33 || accessibility(context)) return "allowed";
        AppOpsManager ops = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        try {
            return ops.unsafeCheckOpNoThrow("android:access_restricted_settings", android.os.Process.myUid(), context.getPackageName()) == AppOpsManager.MODE_ALLOWED ? "allowed" : "denied";
        } catch (IllegalArgumentException noSwitch) {
            return "allowed";
        } catch (SecurityException hidden) {
            return "";
        }
    }

    /** Advanced Protection can keep apps like this one from using Accessibility. OCADE only explains it. */
    static boolean advancedProtection(Context context) {
        if (Build.VERSION.SDK_INT < 36) return false;
        AdvancedProtectionManager manager = context.getSystemService(AdvancedProtectionManager.class);
        return manager != null && manager.isAdvancedProtectionEnabled();
    }

    static boolean notifications(Context context) {
        return ((NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled();
    }

    static boolean background(Context context) {
        return ((PowerManager) context.getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(context.getPackageName());
    }

    static Intent page(Context context, String name) {
        Uri self = Uri.parse("package:" + context.getPackageName());
        switch (name) {
            case "accessibility": return new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            case "notifications": return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            case "battery": return new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            default: return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, self); // restricted settings are allowed from here
        }
    }

    /** Tells ocade.in what is allowed now. The service does it while it runs; this is for when it was switched off. */
    static void tell(Context context) {
        String token = Store.token(context);
        if (token.isEmpty() || accessibility(context)) return;
        new Thread(() -> {
            try {
                Api.call("poll", new JSONObject().put("away", true).put("state", state(context)), token);
            } catch (Api.Error | JSONException offline) {
                // Told the next time this app is opened.
            }
        }, "ocade-state").start();
    }

    /** For the Permissions page on ocade.in. */
    static JSONObject state(Context context) throws JSONException {
        JSONObject p = new JSONObject().put("accessibility", accessibility(context) ? "allowed" : "denied").put("notifications", notifications(context) ? "allowed" : "denied")
            .put("battery", background(context) ? "allowed" : "denied").put("screen", accessibility(context) ? "allowed" : "denied");
        String restricted = restricted(context);
        if (Build.VERSION.SDK_INT >= 33 && !restricted.isEmpty()) p.put("restricted", restricted);
        return new JSONObject().put("version", BuildConfig.VERSION_NAME).put("permissions", p);
    }

    static final String NOTIFY = Manifest.permission.POST_NOTIFICATIONS;
}
