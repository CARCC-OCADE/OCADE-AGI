package in.ocade.bubble;

import android.accessibilityservice.AccessibilityService;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.accessibility.AccessibilityEvent;
import org.json.JSONObject;

/**
 * Waits for tasks sent from ocade.in and carries them out. Nothing runs on the phone between tasks
 * except a light check every few seconds; the bubble shows exactly while a task is running.
 */
public final class OcadeService extends AccessibilityService {
    private static final String TAG = "OcadeService";
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean alive;
    private volatile Agent agent;
    private Bubble bubble;

    @Override
    protected void onServiceConnected() {
        alive = true;
        bubble = new Bubble(this, new Bubble.Actions() {
            @Override public void stop() {
                Agent a = agent;
                if (a != null) a.stop();
            }

            @Override public void prompt(String text) {
                Agent a = agent;
                if (a != null) a.prompt(text);
            }
        });
        Thread loop = new Thread(this::loop, "ocade-tasks");
        loop.setDaemon(true);
        loop.start();
    }

    private void loop() {
        PhoneTools tools = new PhoneTools(this);
        while (alive) {
            String token = Store.token(this);
            try {
                if (!token.isEmpty()) {
                    JSONObject task = Api.call("poll", new JSONObject(), token).optJSONObject("task");
                    if (task != null) runTask(token, tools, task);
                }
            } catch (Api.Error e) {
                if (e.code.equals("device_revoked")) Store.saveToken(this, "");
            } catch (Exception e) {
                Log.w(TAG, "task loop", e);
            }
            try {
                Thread.sleep(4000);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    private void runTask(String token, PhoneTools tools, JSONObject task) throws Exception {
        agent = new Agent(token, tools);
        main.post(bubble::show);
        try {
            String status = agent.run(task);
            Log.i(TAG, "task " + task.optString("id") + " " + status);
        } finally {
            agent = null;
            main.post(bubble::hide);
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override
    public void onInterrupt() {
        Agent a = agent;
        if (a != null) a.stop();
    }

    @Override
    public void onDestroy() {
        alive = false;
        onInterrupt();
        super.onDestroy();
    }
}
