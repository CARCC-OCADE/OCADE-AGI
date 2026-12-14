package in.ocade.bubble;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Runs one task: the server plans each step with Gemini, the phone tools carry it out. */
final class Agent {
    static final int MAX_STEPS = 40;

    private final String token;
    private final PhoneTools tools;
    private volatile boolean stopped;
    private volatile String extra;

    Agent(String token, PhoneTools tools) {
        this.token = token;
        this.tools = tools;
    }

    void stop() {
        stopped = true;
    }

    /** An instruction typed into the bubble's Prompt, added before the next step. */
    void prompt(String text) {
        extra = text;
    }

    /** Returns the final status: done, failed or cancelled. */
    String run(JSONObject task) throws JSONException {
        String id = task.getString("id");
        JSONArray contents = new JSONArray().put(userText("Goal: " + task.getString("goal") + "\nPhone: Android"));
        for (int step = 1; step <= MAX_STEPS; step++) {
            if (stopped) return finish(id, "failed", "Stopped from the OCADE bubble");
            if (extra != null) {
                contents.put(userText("The user adds: " + extra));
                extra = null;
            }
            JSONObject content;
            try {
                content = plan(id, contents);
            } catch (Api.Error e) {
                if (e.code.startsWith("task_")) return "cancelled";
                return finish(id, "failed", "planning failed: " + e.code);
            }
            JSONArray parts = content == null ? null : content.optJSONArray("parts");
            if (parts == null || parts.length() == 0) return finish(id, "failed", "the model returned no step");
            contents.put(content);
            JSONArray responses = new JSONArray();
            for (int i = 0; i < parts.length(); i++) {
                JSONObject call = parts.getJSONObject(i).optJSONObject("functionCall");
                if (call == null) continue;
                String name = call.optString("name");
                JSONObject args = call.optJSONObject("args") == null ? new JSONObject() : call.optJSONObject("args");
                if (name.equals("finish")) return finish(id, "done", args.optString("summary", "done"));
                if (name.equals("fail")) return finish(id, "failed", args.optString("reason", "failed"));
                if (stopped) return finish(id, "failed", "Stopped from the OCADE bubble");
                Object[] result = tools.run(name, args);
                String output = (String) result[1];
                report(id, new JSONObject().put("entry", new JSONObject().put("step", step).put("action", name)
                    .put("ok", result[0]).put("output", output.length() > 300 ? output.substring(0, 300) : output)));
                responses.put(new JSONObject().put("functionResponse", new JSONObject().put("name", name)
                    .put("response", new JSONObject().put("ok", result[0]).put("output", output))));
            }
            contents.put(responses.length() > 0 ? new JSONObject().put("role", "user").put("parts", responses)
                : userText("Use a tool, or call finish."));
        }
        return finish(id, "failed", "stopped after " + MAX_STEPS + " steps");
    }

    private JSONObject plan(String id, JSONArray contents) throws Api.Error, JSONException {
        for (int attempt = 0; ; attempt++) {
            try {
                return Api.call("step", new JSONObject().put("task_id", id).put("contents", contents), token).optJSONObject("content");
            } catch (Api.Error e) {
                boolean retry = e.code.equals("network") || e.code.equals("unavailable") || e.status >= 500;
                if (!retry || attempt == 2) throw e;
                try {
                    Thread.sleep(10_000L * (attempt + 1));
                } catch (InterruptedException ignored) {
                    throw e;
                }
            }
        }
    }

    private static JSONObject userText(String text) throws JSONException {
        return new JSONObject().put("role", "user").put("parts", new JSONArray().put(new JSONObject().put("text", text)));
    }

    private void report(String id, JSONObject body) throws JSONException {
        try {
            Api.call("report", body.put("task_id", id), token);
        } catch (Api.Error ignored) {
            // The step still ran; the website shows the last report that arrived.
        }
    }

    private String finish(String id, String status, String result) throws JSONException {
        report(id, new JSONObject().put("status", status).put("result", result));
        return status;
    }
}
