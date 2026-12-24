package in.ocade.bubble;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.accessibility.AccessibilityEvent;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Waits for tasks sent from ocade.in and carries them out. Between tasks nothing on the screen is read: the service only
 * waits for the instant channel, with a slow check as backup. The bubble is on screen exactly while a task runs.
 */
public final class OcadeService extends AccessibilityService {
    private static final String TAG = "OcadeService";
    private static final long BACKUP_MS = 20_000, POLL_MS = 1_500, STATE_MS = 30_000;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Semaphore look = new Semaphore(0);
    private volatile boolean alive;
    private volatile Agent agent;
    private Bubble bubble;
    private Wake wake;
    private long stateAt = -STATE_MS;

    @Override
    protected void onServiceConnected() {
        alive = true;
        bubble = new Bubble(this, new Bubble.Actions() {
            @Override public void stop() {
                Agent a = agent;
                if (a != null) a.stop();
            }

            @Override public void pause(boolean on) {
                Agent a = agent;
                if (a != null) a.pause(on);
            }

            @Override public void prompt(String text) {
                Agent a = agent;
                if (a != null) a.prompt(text);
            }
        });
        wake = new Wake(new Wake.Actions() {
            @Override public void look() {
                look.release();
            }

            @Override public void cancelled(String task) {
                Agent a = agent;
                if (a != null && a.isFor(task)) a.cancelled(); // stopped on the website or another device
            }
        });
        Thread loop = new Thread(this::loop, "ocade-tasks");
        loop.setDaemon(true);
        loop.start();
    }

    private void loop() {
        PhoneTools tools = new PhoneTools(this);
        boolean carried = false;
        while (alive) {
            String token = Store.token(this);
            try {
                if (!token.isEmpty()) {
                    JSONObject body = new JSONObject();
                    if (System.currentTimeMillis() - stateAt > STATE_MS) {
                        stateAt = System.currentTimeMillis();
                        body.put("state", Setup.state(this));
                    }
                    JSONObject reply = Api.call("poll", body, token);
                    wake.use(reply.optJSONObject("wake"));
                    JSONObject task = reply.optJSONObject("task"), rules = reply.optJSONObject("rules");
                    if (!carried) {
                        carryOn(token, tools, rules); // the task just handed out is one of them
                        carried = true;
                        continue;
                    }
                    if (task != null) {
                        runTask(token, tools, task, rules);
                        continue; // another one may be waiting already
                    }
                }
            } catch (Api.Error e) {
                if (e.code.equals("device_revoked")) {
                    Store.saveToken(this, "");
                    wake.close();
                }
                if (e.code.equals("network")) carried = false;
            } catch (Exception e) {
                Log.w(TAG, "task loop", e);
            }
            try {
                if (look.tryAcquire(wake.up ? BACKUP_MS : POLL_MS, TimeUnit.MILLISECONDS)) look.drainPermits();
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    /** After a restart or lost internet: goes on with the tasks this phone had started. */
    private void carryOn(String token, PhoneTools tools, JSONObject rules) throws Exception {
        JSONArray open = Api.call("running", new JSONObject(), token).optJSONArray("tasks");
        for (int i = 0; open != null && i < open.length(); i++) runTask(token, tools, open.getJSONObject(i), rules);
    }

    private void runTask(String token, PhoneTools tools, JSONObject task, JSONObject rules) throws Exception {
        String scope = task.optJSONArray("scope") == null ? "" : task.getJSONArray("scope").optString(0);
        if (scope.startsWith("do:")) {
            settings(token, task, scope);
            return;
        }
        tools.resume();
        agent = new Agent(this, token, tools, new Guard(rules, task.optString("permission")));
        boolean wakes = Setup.background(this); // "Answer with the screen off"
        main.post(() -> bubble.show(wakes));
        try {
            String status = agent.run(task);
            Log.i(TAG, "task " + task.optString("id") + " " + status);
        } finally {
            agent = null;
            main.post(bubble::hide);
        }
    }

    /** Lets a finger of OCADE's own through the bubble, when its way leads over it. False when the bubble is not in the way. */
    boolean aside(boolean on, float x1, float y1, float x2, float y2) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        boolean[] moved = {false};
        main.post(() -> {
            moved[0] = bubble.aside(on, x1, y1, x2, y2);
            done.countDown();
        });
        done.await(1, TimeUnit.SECONDS);
        return moved[0];
    }

    /** "Open settings" on the Permissions page: the only action without a model that a phone knows. */
    private void settings(String token, JSONObject task, String scope) throws Exception {
        boolean known = scope.equals("do:settings");
        if (known) startActivity(Setup.page(this, new JSONObject(task.getString("goal")).optString("name")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Api.call("report", new JSONObject().put("task_id", task.getString("id")).put("status", known ? "done" : "failed")
            .put("result", known ? "Opened the settings page on the phone." : "A phone cannot do that. Choose a computer."), token);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override
    public void onInterrupt() {} // asks a screen reader to stop talking; any app can send it, and it must not end a task

    @Override
    public void onDestroy() {
        alive = false;
        if (wake != null) wake.close();
        look.release();
        Agent a = agent;
        if (a != null) a.leave();
        Setup.tell(getApplicationContext());
        super.onDestroy();
    }
}
