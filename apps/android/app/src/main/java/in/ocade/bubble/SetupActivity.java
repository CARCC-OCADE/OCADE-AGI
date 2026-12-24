package in.ocade.bubble;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The steps that let OCADE do tasks on this phone, each with a picture, the right settings page and a tick once Android
 * says it is done. Leaving any step out keeps chat and sending tasks to a computer working.
 */
public final class SetupActivity extends Activity {
    private static final int INK = 0xFFF4F1EA, MUTED = 0xFFA9B3B0, PANEL = 0xFF121A18, GREEN = 0xFF3DDC97;
    private LinearLayout page;
    // One screen, so one message: it outlives turning the phone, also while the link is still being used.
    private static int message;
    private static SetupActivity shown;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) message = 0;
        shown = this;
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xFF070B0A);
        scroll.setFitsSystemWindows(true);
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20), dp(28), dp(20), dp(32));
        scroll.addView(page);
        setContentView(scroll);
        redeem(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        redeem(intent);
    }

    private void redeem(Intent intent) {
        String claim = intent.getStringExtra("claim");
        if (claim == null) return;
        intent.removeExtra("claim");
        redeem(claim, false);
    }

    /** `sure`: the person said yes to the question of confirm(). */
    private void redeem(String claim, boolean sure) {
        message = R.string.setup_connecting;
        new Thread(() -> {
            int result = 0;
            try {
                Connect.redeem(this, claim, sure);
            } catch (Api.Error e) {
                if (e.code.equals("confirm")) {
                    runOnUiThread(() -> { if (shown != null) shown.confirm(claim); });
                    return;
                }
                result = e.status == 404 ? R.string.setup_expired : R.string.setup_no_internet;
            } catch (Exception e) {
                result = R.string.setup_not_finished;
            }
            int said = result;
            runOnUiThread(() -> { message = said; if (shown != null) shown.draw(); });
        }).start();
    }

    /** Any web page can open a connect link. A stranger's would let them control this phone. */
    private void confirm(String claim) {
        message = R.string.setup_not_connected;
        draw();
        new AlertDialog.Builder(this).setTitle(R.string.connect_title)
            .setMessage(getString(R.string.connect_text, Build.MANUFACTURER + " " + Build.MODEL))
            .setNegativeButton(R.string.connect_no, null).setPositiveButton(R.string.connect_yes, (d, w) -> { redeem(claim, true); draw(); }).show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        shown = this;
        Setup.tell(this);
        draw(); // the person is back from a settings page: tick what changed
    }

    @Override
    protected void onDestroy() {
        if (shown == this) shown = null;
        super.onDestroy();
    }

    private void draw() {
        page.removeAllViews();
        boolean signedIn = !Store.token(this).isEmpty(), on = Setup.accessibility(this), held = !Setup.restricted(this).equals("allowed");
        page.addView(text(signedIn && on ? R.string.setup_ready : R.string.setup_set_up, 26, INK, true));
        page.addView(text(R.string.setup_intro, 15, MUTED, false));
        if (message != 0) page.addView(text(message, 15, 0xFFF2B84B, true));
        if (Setup.advancedProtection(this) && !on)
            page.addView(card(R.drawable.step_shield, R.string.setup_protection, R.string.setup_protection_text, 0, null, false));
        page.addView(card(R.drawable.step_account, R.string.setup_sign_in, R.string.setup_sign_in_text, signedIn ? 0 : R.string.setup_sign_in, v -> openApp(), signedIn));
        if (Build.VERSION.SDK_INT >= 33 && (held || on))
            page.addView(card(R.drawable.step_restricted, R.string.setup_restricted, R.string.setup_restricted_text,
                on ? 0 : R.string.setup_restricted_button, v -> settings("restricted"), !held));
        page.addView(card(R.drawable.step_accessibility, R.string.setup_accessibility, R.string.setup_accessibility_text,
            on ? 0 : R.string.setup_accessibility_button, v -> settings("accessibility"), on));
        boolean notify = Setup.notifications(this);
        page.addView(card(R.drawable.step_bell, R.string.setup_notifications, R.string.setup_notifications_text, notify ? 0 : R.string.setup_notifications_button, v -> {
            if (Build.VERSION.SDK_INT >= 33 && !shouldShowRequestPermissionRationale(Setup.NOTIFY) && !Store.asked(this)) {
                Store.setAsked(this);
                requestPermissions(new String[] {Setup.NOTIFY}, 1);
            } else settings("notifications");
        }, notify));
        boolean background = Setup.background(this);
        page.addView(card(R.drawable.step_battery, R.string.setup_battery, R.string.setup_battery_text, background ? 0 : R.string.setup_battery_button, v -> settings("battery"), background));
        Button open = button(R.string.setup_open, GREEN, 0xFF06100C);
        open.setOnClickListener(v -> openApp());
        page.addView(open);
    }

    private void openApp() {
        Store.setSetupLater(this);
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    private void settings(String name) {
        try {
            // A task of its own: opened inside this one, it would come back in place of these steps the next time.
            startActivity(Setup.page(this, name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
    }

    private View card(int picture, int title, int body, int action, View.OnClickListener click, boolean done) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(PANEL);
        bg.setCornerRadius(dp(18));
        if (done) bg.setStroke(dp(1), GREEN);
        card.setBackground(bg);
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        space.topMargin = dp(14);
        card.setLayoutParams(space);
        TextView heading = text((done ? "✓ " : "") + getString(title), 18, done ? GREEN : INK, true);
        heading.setContentDescription(getString(done ? R.string.setup_done : R.string.setup_not_done, getString(title)));
        card.addView(heading);
        if (done) return card;
        ImageView image = new ImageView(this);
        image.setImageResource(picture);
        image.setAdjustViewBounds(true);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); // the text below says the same
        card.addView(image, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(120)));
        card.addView(text(body, 15, MUTED, false));
        if (action != 0) {
            Button b = button(action, 0xFF1F2B28, INK);
            b.setOnClickListener(click);
            card.addView(b);
        }
        return card;
    }

    private TextView text(int value, int size, int colour, boolean bold) {
        return text(getString(value), size, colour, bold);
    }

    private TextView text(String value, int size, int colour, boolean bold) {
        TextView v = new TextView(this);
        v.setText(value);
        v.setTextSize(size);
        v.setTextColor(colour);
        v.setLineSpacing(0, 1.2f);
        if (bold) v.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        v.setPadding(0, dp(4), 0, dp(6));
        return v;
    }

    private Button button(int label, int fill, int ink) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTextColor(ink);
        b.setMinHeight(dp(48));
        b.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(fill);
        bg.setCornerRadius(dp(24));
        b.setBackground(bg);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(12);
        b.setLayoutParams(p);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
