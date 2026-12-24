package in.ocade.bubble;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.PowerManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** The phone tool set the server plans with: the screen comes from the accessibility tree, not pixels. */
final class PhoneTools {
    private final OcadeService service;
    private final List<AccessibilityNodeInfo> elements = new ArrayList<>();
    private volatile boolean stopped;

    PhoneTools(OcadeService service) {
        this.service = service;
    }

    void stop() {
        stopped = true;
    }

    void resume() {
        stopped = false;
    }

    /** Waits in short pieces, so Stop never waits for it. */
    private void pause(long ms) throws InterruptedException {
        for (long left = ms; left > 0 && !stopped; left -= 50) Thread.sleep(Math.min(left, 50));
    }

    /** What the phone itself says about the element a step touches (see Guard). */
    Guard.Facts facts(String name, JSONObject args) {
        AccessibilityNodeInfo root = service.getRootInActiveWindow();
        AccessibilityNodeInfo focus = root == null ? null : root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        String focused = focus == null ? "" : label(focus) + " " + (focus.getHintText() == null ? "" : focus.getHintText()) + " " + (focus.getViewIdResourceName() == null ? "" : focus.getViewIdResourceName());
        AccessibilityNodeInfo target = null;
        if (args.has("index") && args.optInt("index", -1) >= 0 && args.optInt("index") < elements.size()) target = elements.get(args.optInt("index"));
        else if (args.has("x") && args.has("y")) target = at(args.optInt("x"), args.optInt("y"));
        else if (name.equals("type_text")) target = focus;
        if (target != null) target.refresh(); // judged by what it says now, not when the screen was read
        boolean secret = target != null && target.isPassword();
        return new Guard.Facts(target == null ? "" : label(target) + (name.equals("type_text") && target.getHintText() != null ? " " + target.getHintText() : ""), root == null ? "" : appName(String.valueOf(root.getPackageName())), focused, secret);
    }

    /** The words on an element, or on what it contains: a button's label often sits on a child. */
    private static String label(AccessibilityNodeInfo node) {
        if (node.isPassword()) return "password";
        String own = words(node);
        if (!own.isEmpty()) return own;
        StringBuilder inside = new StringBuilder();
        for (int i = 0; i < node.getChildCount() && inside.length() < 120; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) inside.append(label(child)).append(' ');
        }
        return inside.toString().trim();
    }

    /** An icon button often has an empty text and its name in the description. */
    private static String words(AccessibilityNodeInfo node) {
        CharSequence text = node.getText() != null && node.getText().length() > 0 ? node.getText() : node.getContentDescription();
        return text == null ? "" : text.toString();
    }

    private AccessibilityNodeInfo at(int x, int y) {
        AccessibilityNodeInfo best = null;
        long area = Long.MAX_VALUE;
        Rect r = new Rect();
        for (AccessibilityNodeInfo node : elements) {
            node.getBoundsInScreen(r);
            long size = (long) r.width() * r.height();
            if (r.contains(x, y) && size < area) {
                best = node;
                area = size;
            }
        }
        return best;
    }

    private String appName(String packageName) {
        PackageManager pm = service.getPackageManager();
        try {
            return pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString().toLowerCase(Locale.ROOT);
        } catch (PackageManager.NameNotFoundException e) {
            return packageName;
        }
    }

    /** Why nothing can be done on this phone right now, or "". A task that arrives while the screen is off may turn it on. */
    String unreachable() throws InterruptedException {
        PowerManager power = (PowerManager) service.getSystemService(Context.POWER_SERVICE);
        for (int i = 0; i < 20 && !power.isInteractive() && !stopped; i++) pause(100); // the bubble is turning it on
        if (!power.isInteractive()) return "The screen of the phone is off. Turn it on and send the task again. If OCADE may turn it on by itself, allow Answer with the screen off on the phone.";
        KeyguardManager lock = (KeyguardManager) service.getSystemService(Context.KEYGUARD_SERVICE);
        if (!lock.isKeyguardLocked()) return "";
        if (lock.isDeviceSecure()) return "The phone is locked. Unlock it and send the task again. OCADE never enters a PIN or pattern.";
        DisplayMetrics m = service.getResources().getDisplayMetrics();
        gesture("swipe", m.widthPixels / 2f, m.heightPixels * .8f, m.widthPixels / 2f, m.heightPixels * .2f, 200);
        for (int i = 0; i < 20 && lock.isKeyguardLocked() && !stopped; i++) pause(100);
        return lock.isKeyguardLocked() ? "The phone is locked. Unlock it and send the task again." : "";
    }

    /** Runs one tool; returns {ok, output}. */
    Object[] run(String name, JSONObject args) {
        try {
            switch (name) {
                case "read_screen": return ok(readScreen());
                case "tap": return ok(tap(args));
                case "type_text": return ok(typeText(args.getString("text"), args.has("index") ? args.getInt("index") : -1));
                case "swipe": return ok(swipe(args.getString("direction")));
                case "press": return ok(press(args.getString("key")));
                case "open_app": return ok(openApp(args.getString("name")));
                case "wait":
                    pause((long) (Math.min(args.optDouble("seconds", 1), 10) * 1000));
                    return ok("waited");
                default: return new Object[] {false, "unknown tool " + name};
            }
        } catch (Exception e) {
            String message = e.getClass().getSimpleName() + ": " + e.getMessage();
            return new Object[] {false, message.length() > 500 ? message.substring(0, 500) : message};
        }
    }

    private static Object[] ok(String output) {
        return new Object[] {true, output.length() > 6000 ? output.substring(0, 6000) : output};
    }

    /** The screen once it has stopped changing. A tap on a page that is still coming or going is lost, or hits the page
     * behind it; a page that never rests (a clock, a video) is read as it is after a good second. */
    String readScreen() throws InterruptedException {
        String now = describe(), before;
        int looks = 0;
        do {
            before = now;
            pause(100);
            now = describe();
        } while (!stopped && ++looks < 10 && !(now.equals(before) && focused()));
        return now;
    }

    /** While one page replaces another, for a moment no window takes input. */
    private boolean focused() {
        for (AccessibilityWindowInfo window : service.getWindows()) if (window.isFocused()) return true;
        return false;
    }

    private String describe() {
        elements.clear();
        StringBuilder out = new StringBuilder();
        List<AccessibilityNodeInfo> roots = new ArrayList<>();
        for (AccessibilityWindowInfo window : service.getWindows()) {
            AccessibilityNodeInfo root = window.getRoot();
            if (root != null && !root.getPackageName().toString().equals(service.getPackageName())) roots.add(root);
        }
        if (roots.isEmpty() && service.getRootInActiveWindow() != null) roots.add(service.getRootInActiveWindow());
        for (AccessibilityNodeInfo root : roots) {
            out.append("App: ").append(root.getPackageName()).append('\n');
            walk(root, out, 0);
        }
        return elements.isEmpty() ? "(nothing readable on screen)" : out.toString();
    }

    private void walk(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 40 || elements.size() >= 200) return;
        if (node.isVisibleToUser()) {
            String text = node.isPassword() ? "(the person types here: password)" : words(node);
            boolean useful = !text.isEmpty() || node.isClickable() || node.isEditable() || node.isCheckable();
            if (useful) {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                if (r.width() > 0 && r.height() > 0) {
                    elements.add(node);
                    String kind = node.getClassName() == null ? "View" : node.getClassName().toString().replaceAll(".*\\.", "");
                    out.append('[').append(elements.size() - 1).append("] ").append(kind)
                        .append(" '").append(text.replace('\n', ' ')).append("' (")
                        .append(r.centerX()).append(',').append(r.centerY()).append(')');
                    if (node.isEditable()) out.append(" editable");
                    if (node.isCheckable()) out.append(node.isChecked() ? " on" : " off");
                    out.append('\n');
                }
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) walk(node.getChild(i), out, depth + 1);
    }

    private String tap(JSONObject args) throws Exception {
        if (args.has("index")) {
            AccessibilityNodeInfo node = element(args.getInt("index"));
            for (AccessibilityNodeInfo n = node; n != null; n = n.getParent())
                if (n.isClickable() && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return "tapped element " + args.getInt("index");
            Rect r = new Rect();
            node.getBoundsInScreen(r);
            gesture("tap", r.centerX(), r.centerY(), r.centerX(), r.centerY(), 60);
            return "tapped element " + args.getInt("index") + " at its place on the screen";
        }
        if (!args.has("x") || !args.has("y")) throw new IllegalArgumentException("give an element index, or x and y");
        float x = (float) args.getDouble("x"), y = (float) args.getDouble("y");
        gesture("tap", x, y, x, y, 60);
        return "tapped (" + (int) x + "," + (int) y + ")";
    }

    private AccessibilityNodeInfo element(int index) {
        if (index < 0 || index >= elements.size()) throw new IllegalArgumentException("no element " + index + " on the last read_screen");
        return elements.get(index);
    }

    private String typeText(String text, int index) {
        AccessibilityNodeInfo target = index >= 0 ? element(index) : null;
        if (target == null && service.getRootInActiveWindow() != null)
            target = service.getRootInActiveWindow().findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null) throw new IllegalStateException("no text field is focused; tap one first");
        if (index >= 0) target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        Bundle bundle = new Bundle();
        CharSequence before = target.getText();
        String value = target.isShowingHintText() || before == null ? text : before + text;
        bundle.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
        if (!target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, bundle)) throw new IllegalStateException("that field does not accept text");
        return "typed " + text.length() + " characters";
    }

    private String swipe(String direction) throws Exception {
        DisplayMetrics m = service.getResources().getDisplayMetrics();
        float w = m.widthPixels, h = m.heightPixels;
        float[] p;
        switch (direction) {
            case "up": p = new float[] {w / 2, h * .75f, w / 2, h * .25f}; break;
            case "down": p = new float[] {w / 2, h * .25f, w / 2, h * .75f}; break;
            case "left": p = new float[] {w * .85f, h / 2, w * .15f, h / 2}; break;
            case "right": p = new float[] {w * .15f, h / 2, w * .85f, h / 2}; break;
            default: throw new IllegalArgumentException("direction must be up, down, left or right");
        }
        gesture("swipe", p[0], p[1], p[2], p[3], 350);
        return "swiped " + direction;
    }

    /** Fails when Android did not carry it out, so that the plan does not count on it. */
    private void gesture(String what, float x1, float y1, float x2, float y2, long ms) throws InterruptedException {
        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, ms)).build();
        boolean under = service.aside(true, x1, y1, x2, y2);
        if (under) pause(120); // Android does not say when a window has really let go of touches; this is several frames
        CountDownLatch latch = new CountDownLatch(1);
        boolean[] done = {false};
        try {
            service.dispatchGesture(g, new AccessibilityService.GestureResultCallback() {
                @Override public void onCompleted(GestureDescription d) { done[0] = true; latch.countDown(); }
                @Override public void onCancelled(GestureDescription d) { latch.countDown(); }
            }, null);
            latch.await(5, TimeUnit.SECONDS);
        } finally {
            if (under) service.aside(false, x1, y1, x2, y2);
        }
        pause(250);
        if (!done[0]) throw new IllegalStateException(what + " was not delivered");
    }

    private String press(String key) {
        int action;
        switch (key) {
            case "back": action = AccessibilityService.GLOBAL_ACTION_BACK; break;
            case "home": action = AccessibilityService.GLOBAL_ACTION_HOME; break;
            case "recents": action = AccessibilityService.GLOBAL_ACTION_RECENTS; break;
            case "enter":
                AccessibilityNodeInfo root = service.getRootInActiveWindow();
                AccessibilityNodeInfo focus = root == null ? null : root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                if (focus != null && Build.VERSION.SDK_INT >= 30
                        && focus.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId())) return "pressed enter";
                throw new IllegalStateException("enter is not available here");
            default: throw new IllegalArgumentException("key must be back, home, recents or enter");
        }
        if (!service.performGlobalAction(action)) throw new IllegalStateException(key + " was not delivered");
        return "pressed " + key;
    }

    private String openApp(String name) {
        PackageManager pm = service.getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        String wanted = name.trim().toLowerCase(Locale.ROOT);
        ResolveInfo best = null;
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String label = info.loadLabel(pm).toString().toLowerCase(Locale.ROOT), english = englishLabel(pm, info).toLowerCase(Locale.ROOT);
            if (label.equals(wanted) || english.equals(wanted)) { best = info; break; }
            if (best == null && (label.contains(wanted) || english.contains(wanted))) best = info;
        }
        if (best == null) throw new IllegalArgumentException("no app named " + name + " is installed");
        Intent open = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
        if (open == null) throw new IllegalStateException(name + " cannot be opened");
        service.startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return "opened " + best.loadLabel(pm);
    }

    /** The app's name in English: the model may say "Settings" on a phone that shows सेटिंग. */
    private String englishLabel(PackageManager pm, ResolveInfo info) {
        int id = info.activityInfo.labelRes != 0 ? info.activityInfo.labelRes : info.activityInfo.applicationInfo.labelRes;
        if (id == 0) return "";
        try {
            Configuration english = new Configuration(service.getResources().getConfiguration());
            english.setLocale(Locale.ENGLISH);
            return service.createPackageContext(info.activityInfo.packageName, 0).createConfigurationContext(english).getText(id).toString();
        } catch (PackageManager.NameNotFoundException | Resources.NotFoundException e) {
            return ""; // removed a moment ago, or its texts cannot be read: the name on the screen still counts
        }
    }
}
