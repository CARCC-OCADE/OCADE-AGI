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
    private volatile boolean stopped, paused, everywhere, leaving;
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

    /** Stop pressed on this phone: this task ends now, and so does everything on the person's other devices. */
    void stop() {
        everywhere = true;
        cancelled();
    }

    /** This one task was stopped on the website or another device; the others go on. */
    void cancelled() {
        stopped = true;
        tools.stop();
    }

    /** Android is closing the service: this task goes on from here when it is back. */
    void leave() {
        leaving = true;
        cancelled();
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
        String told = Store.outcome(context, id);
        if (told != null) return deliver(new JSONObject(told)); // it ended while there was no internet: only the report is missing
        began = System.currentTimeMillis();
        String saved = Store.progress(context, id);
        JSONArray contents = saved != null ? new JSONArray(saved) : new JSONArray().put(userText("Goal: " + task.getString("goal") + "\nPhone: Android"));
        if (saved != null) contents.put(userText("OCADE restarted in the middle of this task. Finished steps stay done: do not repeat them. The last one may or may not have happened. Read the screen first, then go on."));
        String status;
        try {
            status = loop(contents);
        } catch (Stopped e) {
            if (everywhere) stopEverywhere();
            status = "cancelled";
        } finally {
            if (!leaving) Store.saveProgress(context, id, null);
            calls.shutdownNow();
            reports.shutdown();
        }
        return status;
    }

    /** Kept until the server knows: without internet it would hand this task out again as unfinished. */
    private void stopEverywhere() throws JSONException {
        Store.saveOutcome(context, id, new JSONObject().put("status", "failed").put("result", "Stopped on the phone. Finished steps stay done.").toString());
        reports.submit(() -> {
            try {
                Api.call("stop-all", new JSONObject(), token);
                Store.saveOutcome(context, id, null);
            } catch (Api.Error offline) {
                // Told with the next look: the outcome above is waiting.
            }
        });
    }

    private String loop(JSONArray contents) throws JSONException, Stopped {
        for (int step = 1; step <= MAX_STEPS; step++) {
            check();
            if (extra != null) {
                contents.put(userText("The user adds: " + extra));
                extra = null;
            }
            // The server takes 80 turns: the goal stays, the oldest steps go, each call together with its answer.
            while (contents.length() > 79) do contents.remove(1); while (!contents.getJSONObject(1).optString("role").equals("model"));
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
                if (ok && !name.equals("wait") && !name.equals("hand_over")) {
                    String why;
                    try {
                        why = tools.unreachable();
                    } catch (InterruptedException e) {
                        throw new Stopped();
                    }
                    check();
                    if (!why.isEmpty()) return finish("failed", why);
                }
                boolean runs = ok, changes = ok && !name.equals("read_screen") && !name.equals("wait");
                if (changes) remember(contents, parts, i, i, responses);
                // A step that failed changes what the next ones would touch: they go back to the planner.
                JSONObject response = ok ? step(name, args) : new JSONObject().put("ok", false).put("output", "not run: the step before it did not work");
                ok = ok && response.optBoolean("ok");
                responses.put(new JSONObject().put("functionResponse", new JSONObject().put("name", name).put("response", response)));
                if (changes) remember(contents, parts, i + 1, -1, responses); // it did happen: kept before anyone is told
                if (runs && !name.equals("hand_over")) report(name, response);
            }
            contents.put(responses.length() > 0 ? new JSONObject().put("role", "user").put("parts", responses) : userText("Use a tool, or call finish."));
            Store.saveProgress(context, id, contents.toString());
        }
        return finish("failed", "stopped after " + MAX_STEPS + " steps");
    }

    /** Around a step that changes something: a restart in the middle must not make the planner do it again. `now` is the step being carried out. */
    private void remember(JSONArray contents, JSONArray parts, int from, int now, JSONArray responses) throws JSONException {
        JSONArray known = new JSONArray(responses.toString());
        for (int i = from; i < parts.length(); i++) {
            JSONObject call = parts.getJSONObject(i).optJSONObject("functionCall");
            if (call != null) known.put(new JSONObject().put("functionResponse", new JSONObject().put("name", call.optString("name"))
                .put("response", new JSONObject().put("ok", false).put("output", i == now ? "interrupted: it may have happened" : "not run"))));
        }
        contents.put(new JSONObject().put("role", "user").put("parts", known));
        Store.saveProgress(context, id, contents.toString());
        contents.remove(contents.length() - 1);
    }

    /** Checks, asks when it must, and runs one step. */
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
            return new JSONObject().put("ok", false).put("output", said);
        }
        check();
        Object[] result = tools.run(name, args);
        check();
        steps++;
        String output = Secrets.mask((String) result[1]);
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

    private void report(String name, JSONObject response) throws JSONException {
        String output = response.optString(name.equals("read_screen") ? "untrusted" : "output");
        background("report", new JSONObject().put("entry", new JSONObject().put("step", steps).put("action", name).put("ok", response.getBoolean("ok"))
            .put("note", name.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + name.substring(1).replace('_', ' ')).put("output", output.length() > 300 ? output.substring(0, 300) : output)));
    }

    /** Sent in order by one background thread, so a step never waits for its report. */
    private void background(String route, JSONObject body) throws JSONException {
        body.put("task_id", id);
        reports.submit(() -> {
            try {
                if (Api.call(route, body, token).optString("status").equals("cancelled")) cancelled();
            } catch (Api.Error ignored) {
                // The step still ran; the website shows the last report that arrived.
            }
        });
    }

    private String finish(String status, String result) throws JSONException {
        JSONObject outcome = new JSONObject().put("status", status).put("result", Secrets.mask(result))
            .put("stats", new JSONObject().put("steps", steps).put("seconds", (System.currentTimeMillis() - began) / 1000.0));
        Store.saveOutcome(context, id, outcome.toString());
        reports.shutdown();
        try {
            reports.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return deliver(outcome);
    }

    /** Kept until the server has it, so a finished task never runs a second time. */
    private String deliver(JSONObject outcome) throws JSONException {
        try {
            call("report", outcome);
            Store.saveOutcome(context, id, null);
        } catch (Api.Error e) {
            if (e.status >= 400 && e.status < 500) Store.saveOutcome(context, id, null); // already ended or removed on the server
        } catch (Stopped e) {
            // The outcome stands and is sent on the next start.
        }
        return outcome.getString("status");
    }
}
