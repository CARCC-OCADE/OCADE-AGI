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
    private String message = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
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

    /** `sure`: the person said yes to a link that was made on another network. */
    private void redeem(String claim, boolean sure) {
        message = "Connecting to your account…";
        new Thread(() -> {
            String result = "";
            try {
                Connect.redeem(this, claim, sure);
            } catch (Api.Error e) {
                if (e.code.equals("confirm")) {
                    runOnUiThread(() -> confirm(claim));
                    return;
                }
                result = e.status == 404 ? "That link has expired or was already used. In OCADE, open Connected devices and tap Let OCADE control this phone again." : "No internet. Check the connection, then tap Let OCADE control this phone again.";
            } catch (Exception e) {
                result = "Connecting did not finish. Tap Let OCADE control this phone again.";
            }
            String shown = result;
            runOnUiThread(() -> { message = shown; if (!isDestroyed()) draw(); });
        }).start();
    }

    /** Any web page can open a connect link. A stranger's would let them control this phone. */
    private void confirm(String claim) {
        message = "This phone was not connected.";
        if (isDestroyed()) return;
        draw();
        new AlertDialog.Builder(this).setTitle("Connect this phone?")
            .setMessage("This link was made on another network. It lets that OCADE account control this phone. Continue only if you tapped Connect on ocade.in yourself just now.")
            .setNegativeButton("Do not connect", null).setPositiveButton("Connect my phone", (d, w) -> { redeem(claim, true); draw(); }).show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        draw(); // the person is back from a settings page: tick what changed
    }

    private void draw() {
        page.removeAllViews();
        boolean signedIn = !Store.token(this).isEmpty(), on = Setup.accessibility(this), held = !Setup.restricted(this).equals("allowed");
        page.addView(text(signedIn && on ? "This phone is ready" : "Set up phone control", 26, INK, true));
        page.addView(text("OCADE works on this phone only while you run a task. A bubble with Pause and Stop is on screen the whole time.", 15, MUTED, false));
        if (!message.isEmpty()) page.addView(text(message, 15, 0xFFF2B84B, true));
        if (Setup.advancedProtection(this) && !on)
            page.addView(card(R.drawable.step_shield, "Advanced Protection is on", "Android's Advanced Protection can stop apps from outside the Play Store from using Accessibility. This keeps your phone safer, and OCADE will not try to get around it. You can still chat here and send tasks to your computer.", null, null, false));
        page.addView(card(R.drawable.step_account, "Sign in", signedIn ? "This phone is connected to your account." : "Sign in to OCADE. That connects the phone. There is no code.", signedIn ? null : "Sign in", v -> openApp(), signedIn));
        if (Build.VERSION.SDK_INT >= 33 && (held || on))
            page.addView(card(R.drawable.step_restricted, "Allow restricted settings", "Android asks for this because OCADE did not come from the Play Store. On the App info page, tap the three dots at the top right, then Allow restricted settings. If you do not see it, turn on OCADE Control in Accessibility once, close the message, and come back. If Android never shows a message, skip this step.",
                on ? null : "Open App info", v -> settings("restricted"), !held));
        page.addView(card(R.drawable.step_accessibility, "Turn on OCADE Control in Accessibility", "Tap Installed apps or Downloaded apps, then OCADE Control, and switch it on. It lets OCADE read the screen as text and press buttons for your tasks. It is not an accessibility tool. You can switch it off at any time.",
            on ? null : "Open Accessibility", v -> settings("accessibility"), on));
        boolean notify = Setup.notifications(this);
        page.addView(card(R.drawable.step_bell, "Notifications (optional)", "Tells you when a task is done or needs your answer.", notify ? null : "Allow notifications", v -> {
            if (Build.VERSION.SDK_INT >= 33 && !shouldShowRequestPermissionRationale(Setup.NOTIFY) && !Store.asked(this)) {
                Store.setAsked(this);
                requestPermissions(new String[] {Setup.NOTIFY}, 1);
            } else settings("notifications");
        }, notify));
        boolean background = Setup.background(this);
        page.addView(card(R.drawable.step_battery, "Answer with the screen off (optional)", "Find OCADE Control in the list and choose Don't optimise. Without it Android may delay tasks.", background ? null : "Open battery settings", v -> settings("battery"), background));
        Button open = button("Open OCADE", GREEN, 0xFF06100C);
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
            startActivity(Setup.page(this, name));
        } catch (ActivityNotFoundException e) {
            startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
    }

    private View card(int picture, String title, String body, String action, View.OnClickListener click, boolean done) {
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
        TextView heading = text((done ? "✓ " : "") + title, 18, done ? GREEN : INK, true);
        heading.setContentDescription(title + (done ? ", done" : ", not done yet"));
        card.addView(heading);
        if (done) return card;
        ImageView image = new ImageView(this);
        image.setImageResource(picture);
        image.setAdjustViewBounds(true);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); // the text below says the same
        card.addView(image, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(120)));
        card.addView(text(body, 15, MUTED, false));
        if (action != null) {
            Button b = button(action, 0xFF1F2B28, INK);
            b.setOnClickListener(click);
            card.addView(b);
        }
        return card;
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

    private Button button(String label, int fill, int ink) {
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
