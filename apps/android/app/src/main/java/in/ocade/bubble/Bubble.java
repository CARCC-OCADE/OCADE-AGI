package in.ocade.bubble;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The OCADE bubble: on screen only while a task runs. Tapping it opens three round options around it:
 * Open website, Prompt and Stop. It is removed as soon as the task ends.
 */
final class Bubble {
    interface Actions {
        void stop();
        void prompt(String text);
    }

    private final AccessibilityService service;
    private final WindowManager wm;
    private final Actions actions;
    private FrameLayout root;
    private LinearLayout input;
    private boolean open;

    Bubble(AccessibilityService service, Actions actions) {
        this.service = service;
        this.wm = (WindowManager) service.getSystemService(AccessibilityService.WINDOW_SERVICE);
        this.actions = actions;
    }

    private int dp(int v) {
        return Math.round(v * service.getResources().getDisplayMetrics().density);
    }

    private TextView circle(String label, int size, int color) {
        TextView v = new TextView(service);
        v.setText(label);
        v.setTextColor(Color.WHITE);
        v.setGravity(Gravity.CENTER);
        v.setTextSize(size > 50 ? 22 : 11);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {color, 0xFF16B6D4});
        bg.setShape(GradientDrawable.OVAL);
        v.setBackground(bg);
        v.setElevation(dp(6));
        v.setLayoutParams(new FrameLayout.LayoutParams(dp(size), dp(size)));
        return v;
    }

    private WindowManager.LayoutParams params(int w, int h, boolean focusable) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, h,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            (focusable ? 0 : WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.END | Gravity.CENTER_VERTICAL;
        return p;
    }

    void show() {
        if (root != null) return;
        root = new FrameLayout(service);
        TextView main = circle("O", 58, 0xFF5B5BF6);
        main.setContentDescription("OCADE is working. Tap for options.");
        FrameLayout.LayoutParams mp = (FrameLayout.LayoutParams) main.getLayoutParams();
        mp.gravity = Gravity.END | Gravity.CENTER_VERTICAL;
        root.addView(main);
        // Three options on an arc to the left of the bubble.
        String[] labels = {"Web", "Prompt", "Stop"};
        int[][] offsets = {{dp(70), -dp(70)}, {dp(92), 0}, {dp(70), dp(70)}};
        View.OnClickListener[] clicks = {v -> openWebsite(), v -> showInput(), v -> { actions.stop(); hide(); }};
        for (int i = 0; i < 3; i++) {
            TextView option = circle(labels[i], 48, i == 2 ? 0xFFEF4444 : 0xFF5B5BF6);
            FrameLayout.LayoutParams op = (FrameLayout.LayoutParams) option.getLayoutParams();
            op.gravity = Gravity.END | Gravity.CENTER_VERTICAL;
            op.rightMargin = offsets[i][0];
            op.topMargin = offsets[i][1];
            option.setVisibility(View.GONE);
            option.setOnClickListener(clicks[i]);
            option.setTag("option");
            root.addView(option);
        }
        main.setOnClickListener(v -> toggle());
        wm.addView(root, params(dp(66), dp(66), false));
    }

    private void toggle() {
        open = !open;
        for (int i = 0; i < root.getChildCount(); i++)
            if ("option".equals(root.getChildAt(i).getTag())) root.getChildAt(i).setVisibility(open ? View.VISIBLE : View.GONE);
        wm.updateViewLayout(root, params(open ? dp(150) : dp(66), open ? dp(210) : dp(66), false));
    }

    private void openWebsite() {
        service.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://ocade.in/app")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        if (open) toggle();
    }

    private void showInput() {
        if (input != null) return;
        if (open) toggle();
        input = new LinearLayout(service);
        input.setOrientation(LinearLayout.HORIZONTAL);
        input.setPadding(dp(10), dp(10), dp(10), dp(10));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF141826);
        bg.setCornerRadius(dp(18));
        input.setBackground(bg);
        EditText text = new EditText(service);
        text.setHint("Tell OCADE more");
        text.setTextColor(Color.WHITE);
        text.setHintTextColor(0xFF9AA3C4);
        input.addView(text, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        Button send = new Button(service);
        send.setText("Send");
        send.setOnClickListener(v -> {
            String value = text.getText().toString().trim();
            if (!value.isEmpty()) actions.prompt(value);
            closeInput();
        });
        input.addView(send);
        WindowManager.LayoutParams p = params(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT, true);
        p.gravity = Gravity.BOTTOM;
        p.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE;
        wm.addView(input, p);
        text.requestFocus();
        ((InputMethodManager) service.getSystemService(AccessibilityService.INPUT_METHOD_SERVICE)).showSoftInput(text, 0);
    }

    private void closeInput() {
        if (input != null) wm.removeView(input);
        input = null;
    }

    void hide() {
        closeInput();
        if (root != null) wm.removeView(root);
        root = null;
        open = false;
    }
}
