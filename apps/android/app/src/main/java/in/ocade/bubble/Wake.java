package in.ocade.bubble;

import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONException;
import org.json.JSONObject;

/** The instant channel: ocade.in says "look now" or "this task was stopped". It never carries the task itself. */
final class Wake extends WebSocketListener {
    interface Actions {
        void look();
        void cancelled(String task);
    }

    private final OkHttpClient http = new OkHttpClient.Builder().pingInterval(25, TimeUnit.SECONDS).build();
    private final Actions actions;
    private String topic = "";
    private WebSocket socket;
    volatile boolean up;

    Wake(Actions actions) {
        this.actions = actions;
    }

    /** Called with the details of every poll: opens the channel, or opens it again after it was lost. */
    synchronized void use(JSONObject info) {
        if (info == null || info.optString("key").isEmpty() || (socket != null && info.optString("topic").equals(topic))) return;
        close();
        topic = info.optString("topic");
        socket = http.newWebSocket(new Request.Builder().url(info.optString("url").replaceFirst("^ws", "http") + "?apikey=" + info.optString("key") + "&vsn=1.0.0").build(), this);
    }

    synchronized void close() {
        if (socket != null) socket.cancel();
        socket = null;
        up = false;
    }

    @Override
    public void onOpen(WebSocket ws, Response response) {
        ws.send("{\"topic\":\"realtime:" + topic + "\",\"event\":\"phx_join\",\"ref\":\"1\",\"payload\":{\"config\":{\"broadcast\":{\"self\":false},\"private\":false}}}");
    }

    @Override
    public void onMessage(WebSocket ws, String text) {
        try {
            JSONObject message = new JSONObject(text);
            if (message.optString("event").equals("phx_reply") && message.optString("ref").equals("1")) {
                up = message.getJSONObject("payload").optString("status").equals("ok");
                actions.look();
            } else if (message.optString("event").equals("broadcast")) {
                JSONObject body = message.getJSONObject("payload").getJSONObject("payload");
                if (body.optString("status").equals("cancelled")) actions.cancelled(body.optString("task"));
                else actions.look();
            }
        } catch (JSONException ignored) {
            // Not a message for this app; the next poll covers whatever it meant.
        }
    }

    @Override
    public synchronized void onFailure(WebSocket ws, Throwable error, Response response) {
        if (ws == socket) close();
    }

    @Override
    public synchronized void onClosed(WebSocket ws, int code, String reason) {
        if (ws == socket) close();
    }
}
