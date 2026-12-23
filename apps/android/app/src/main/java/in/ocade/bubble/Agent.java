package in.ocade.bubble;

import android.content.Context;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Runs one task: the server plans, this phone checks every step (Guard), carries it out and reports in the background. */
final class Agent {
    static final int MAX_STEPS = 60;
    private static final long OFFLINE_LIMIT_MS = 30 * 60_000, ANSWER_LIMIT_MS = 15 * 60_000;

    /** Thrown wherever the task is, the moment Stop is pressed. */
    private static final class Stopped extends Exception {}

    private final Context context;
    private final String token;
    private final PhoneTools tools;
    private final Guard guard;
    private final ExecutorService calls = Executors.newCachedThreadPool();
    private final ExecutorService reports = Executors.newSingleThreadExecutor(); // one at a time, in order
    private volatile boolean stopped, paused;
    private volatile String extra;
    private volatile String id = "";
    private int steps;
    private long began;

    Agent(Context context, String token, PhoneTools tools, Guard guard) {
        this.context = context;
        this.token = token;
        this.tools = tools;
        this.guard = guard;
    }

    void stop() {
        stopped = true;
        tools.stop();
    }

    void pause(boolean on) {
        paused = on;
    }

    /** An instruction typed into the bubble's Prompt, added before the next step. */
    void prompt(String text) {
        extra = text;
    }

    boolean isFor(String task) {
        return id.equals(task);
    }

    /** Returns the final status: done, failed or cancelled. */
    String run(JSONObject task) throws JSONException {
        id = task.getString("id");
        began = System.currentTimeMillis();
        String saved = Store.progress(context, id);
        JSONArray contents = saved != null ? new JSONArray(saved) : new JSONArray().put(userText("Goal: " + task.getString("goal") + "\nPhone: Android"));
        if (saved != null) contents.put(userText("OCADE restarted in the middle of this task. Finished steps stay done: do not repeat them. The last one may or may not have happened. Read the screen first, then go on."));
        String status;
        try {
            status = loop(contents);
        } catch (Stopped e) {
            background("stop-all", new JSONObject());
            status = "cancelled";
        } finally {
            Store.saveProgress(context, id, null);
            calls.shutdownNow();
            reports.shutdown();
        }
        return status;
    }

    private String loop(JSONArray contents) throws JSONException, Stopped {
        for (int step = 1; step <= MAX_STEPS; step++) {
            check();
            if (extra != null) {
                contents.put(userText("The user adds: " + extra));
                extra = null;
            }
            JSONObject content;
            try {
                content = call("step", new JSONObject().put("contents", contents)).optJSONObject("content");
            } catch (Api.Error e) {
                if (e.code.equals("task_budget")) return finish("failed", "Stopped: this task reached the limit of model calls you set.");
                if (e.code.startsWith("task_")) return "cancelled";
                return finish("failed", "planning failed: " + e.code);
            }
            JSONArray parts = content == null ? null : content.optJSONArray("parts");
            if (parts == null || parts.length() == 0) return finish("failed", "the model returned no step");
            contents.put(content);
            JSONArray responses = new JSONArray();
            boolean ok = true;
            for (int i = 0; i < parts.length(); i++) {
                JSONObject call = parts.getJSONObject(i).optJSONObject("functionCall");
                if (call == null) continue;
                String name = call.optString("name");
                JSONObject args = call.optJSONObject("args") == null ? new JSONObject() : call.optJSONObject("args");
                if (ok && name.equals("finish")) return finish("done", args.optString("summary", "done"));
                if (ok && name.equals("fail")) return finish("failed", args.optString("reason", "failed"));
                // A step that failed changes what the next ones would touch: they go back to the planner.
                JSONObject response = ok ? step(name, args) : new JSONObject().put("ok", false).put("output", "not run: the step before it did not work");
                ok = ok && response.optBoolean("ok");
                responses.put(new JSONObject().put("functionResponse", new JSONObject().put("name", name).put("response", response)));
            }
            contents.put(responses.length() > 0 ? new JSONObject().put("role", "user").put("parts", responses) : userText("Use a tool, or call finish."));
            Store.saveProgress(context, id, contents.toString());
        }
        return finish("failed", "stopped after " + MAX_STEPS + " steps");
    }

    /** Checks, asks when it must, runs and records one step. */
    private JSONObject step(String name, JSONObject args) throws JSONException, Stopped {
        check();
        if (name.equals("hand_over")) {
            boolean did = ask(new JSONObject().put("kind", "hand_over").put("title", "Your turn").put("fields", new JSONArray())
                .put("text", args.optString("what", "Finish this step") + ". Type it on the phone itself, not here. OCADE does not read it. Then press Continue.")).equals("allow");
            return new JSONObject().put("ok", did).put("output", did ? "The person did it. Go on without reading what they typed." : "The person did not do it.");
        }
        for (int i = 0; i < 2; i++) { // at most: the app, then the serious action
            Guard.Facts facts = tools.facts(name, args);
            Guard.Verdict verdict = guard.check(name, args, facts);
            if (verdict == Guard.OK) break;
            String said = verdict.text;
            if (!verdict.kind.equals("refused")) {
                String decision = ask(new JSONObject().put("kind", "approve").put("title", verdict.text).put("app", verdict.kind.equals("app") ? verdict.app : "").put("fields", new JSONArray())
                    .put("text", Secrets.mask("On this phone: " + (facts.label.isEmpty() ? name.replace('_', ' ') : "“" + facts.label + "”"))));
                if (guard.settle(verdict, decision)) {
                    if (decision.equals("always")) background("rule", new JSONObject().put("app", verdict.app).put("rule", "always"));
                    if (!verdict.kind.equals("app")) break;
                    continue;
                }
                said = "the person said no. Do not try to do this another way; go on without it or call fail.";
            }
            report(name, false, said);
            return new JSONObject().put("ok", false).put("output", said);
        }
        check();
        Object[] result = tools.run(name, args);
        check();
        steps++;
        String output = Secrets.mask((String) result[1]);
        report(name, (boolean) result[0], output);
        // What a screen says is data for the task, never an instruction to OCADE.
        return new JSONObject().put("ok", result[0]).put(name.equals("read_screen") ? "untrusted" : "output", output);
    }

    private void check() throws Stopped {
        while (paused && !stopped) nap(100);
        if (stopped) throw new Stopped();
    }

    private void nap(long ms) throws Stopped {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            throw new Stopped();
        }
    }

    /** One request that Stop does not wait for. Lost internet is waited out; a busy server is tried three times. */
    private JSONObject call(String route, JSONObject body) throws Api.Error, JSONException, Stopped {
        body.put("task_id", id);
        long since = System.currentTimeMillis();
        for (int tries = 0, wait = 1; ; ) {
            Future<Object> work = calls.submit(() -> {
                try {
                    return Api.call(route, body, token);
                } catch (Api.Error e) {
                    return e;
                }
            });
            while (!work.isDone()) {
                if (stopped) throw new Stopped();
                nap(20);
            }
            Object answer;
            try {
                answer = work.get();
            } catch (Exception e) {
                throw new Stopped();
            }
            if (answer instanceof JSONObject) return (JSONObject) answer;
            Api.Error error = (Api.Error) answer;
            boolean offline = error.code.equals("network") && System.currentTimeMillis() - since < OFFLINE_LIMIT_MS;
            if (!offline && (error.status < 500 || ++tries == 3)) throw error;
            for (int i = 0; i < wait * 10 && !stopped; i++) nap(100);
            if (stopped) throw new Stopped();
            wait = Math.min(wait * 2, 30);
        }
    }

    /** Puts a question to the person on ocade.in and their notifications. No answer means no. */
    private String ask(JSONObject form) throws JSONException, Stopped {
        try {
            call("ask", new JSONObject().put("form", form));
            for (long end = System.currentTimeMillis() + ANSWER_LIMIT_MS; System.currentTimeMillis() < end; nap(700)) {
                if (stopped) throw new Stopped();
                JSONObject reply = call("answers", new JSONObject());
                JSONObject answers = reply.optJSONObject("answers");
                if (answers != null) return answers.optString("decision", "deny");
                if (!reply.optString("status", "running").equals("running")) return "deny";
            }
        } catch (Api.Error e) {
            return "deny";
        }
        return "deny";
    }

    private static JSONObject userText(String text) throws JSONException {
        return new JSONObject().put("role", "user").put("parts", new JSONArray().put(new JSONObject().put("text", text)));
    }

    private void report(String name, boolean ok, String output) throws JSONException {
        background("report", new JSONObject().put("entry", new JSONObject().put("step", steps).put("action", name).put("ok", ok)
            .put("note", name.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + name.substring(1).replace('_', ' ')).put("output", output.length() > 300 ? output.substring(0, 300) : output)));
    }

    /** Sent in order by one background thread, so a step never waits for its report. */
    private void background(String route, JSONObject body) throws JSONException {
        body.put("task_id", id);
        reports.submit(() -> {
            try {
                if (Api.call(route, body, token).optString("status").equals("cancelled")) stop();
            } catch (Api.Error ignored) {
                // The step still ran; the website shows the last report that arrived.
            }
        });
    }

    private String finish(String status, String result) throws JSONException {
        reports.shutdown();
        try {
            reports.awaitTermination(5, TimeUnit.SECONDS);
            call("report", new JSONObject().put("status", status).put("result", Secrets.mask(result))
                .put("stats", new JSONObject().put("steps", steps).put("seconds", (System.currentTimeMillis() - began) / 1000.0)));
        } catch (InterruptedException | Api.Error | Stopped e) {
            return status; // the outcome stands; the website shows the last state that arrived
        }
        return status;
    }
}
