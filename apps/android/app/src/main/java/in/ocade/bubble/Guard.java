package in.ocade.bubble;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * What OCADE may do on this phone without asking. The checks run on the phone before every step, so nothing the model
 * or a screen says can skip them: paying, deleting, sending, passwords and permissions are asked every single time, and
 * each app is allowed once, always, or denied.
 */
final class Guard {
    private static final int I = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final Object[][] KINDS = {
        {"password", Pattern.compile("\\b(change|reset|update|set|new|forgot|save) (your |my )?(password|passcode|pin|passkey)\\b|\\bpassword (reset|change)\\b", I)},
        {"admin", Pattern.compile("\\b(allow|while using the app|only this time|grant|activate|turn on|uninstall|install|install anyway|erase all data|factory reset|developer options|authorize)\\b", I)},
        {"pay", Pattern.compile("\\b(pay|payment|buy|purchase|order now|place (your )?order|checkout|subscribe|donate|transfer|send money|add funds|withdraw|bid|proceed to pay|recharge)\\b|भुगतान|खरीदें", I)},
        {"delete", Pattern.compile("\\b(delete|remove|erase|discard|clear all|clear data|clear storage|unsubscribe|deactivate|move to (trash|bin)|block|reset)\\b|हटाएं|मिटाएं", I)},
        {"send", Pattern.compile("\\b(send|reply|post|publish|tweet|share|submit|forward|invite|comment|upload|call|dial)\\b|भेजें", I)},
    };
    private static final Pattern COMPOSE = Pattern.compile("message|reply|comment|compose|chat|type here|write a|post", I);
    private static final Map<String, String> WHAT = new HashMap<>();
    static {
        WHAT.put("pay", "make a payment");
        WHAT.put("delete", "delete or discard something");
        WHAT.put("send", "send or publish something");
        WHAT.put("password", "change a password");
        WHAT.put("admin", "give a permission or change a system setting");
        WHAT.put("blind", "press a place on the screen that it cannot name");
    }

    /** What the phone itself says about the element a step touches. */
    static final class Facts {
        final String label, app, focused;
        final boolean secret;

        Facts(String label, String app, String focused, boolean secret) {
            this.label = label;
            this.app = app;
            this.focused = focused;
            this.secret = secret;
        }
    }

    /** ok: go ahead. refused: with the reason for the model. Otherwise a question for the person. */
    static final class Verdict {
        final String kind, text, app;

        Verdict(String kind, String text, String app) {
            this.kind = kind;
            this.text = text;
            this.app = app;
        }
    }

    static final Verdict OK = new Verdict("ok", "", "");
    private final Map<String, String> rules = new HashMap<>();
    private final Set<String> allowed = new HashSet<>();
    private final Set<String> denied = new HashSet<>();
    private final boolean full;

    Guard(JSONObject rules, String permission) {
        if (rules != null) for (java.util.Iterator<String> it = rules.keys(); it.hasNext(); ) {
            String app = it.next();
            this.rules.put(app, rules.optString(app));
        }
        full = "full".equals(permission);
    }

    static String kindOf(String label) {
        for (Object[] kind : KINDS) if (((Pattern) kind[1]).matcher(label).find()) return (String) kind[0];
        return "";
    }

    static String kind(String name, JSONObject args, Facts facts) {
        switch (name) {
            case "tap":
                return !facts.label.isEmpty() ? kindOf(facts.label) : args.has("index") ? "" : "blind";
            case "press":
                return "enter".equals(args.optString("key")) && COMPOSE.matcher(facts.focused).find() ? "send" : "";
            case "type_text":
                return args.optString("text").endsWith("\n") && COMPOSE.matcher(facts.focused).find() ? "send" : "";
            default:
                return "";
        }
    }

    Verdict check(String name, JSONObject args, Facts facts) {
        if (name.equals("type_text") && (facts.secret || Secrets.holds(args.optString("text")) || Secrets.isField(facts.label)))
            return new Verdict("refused", "refused: this would type a password, one-time code or card number. OCADE never does that. Call hand_over so the person types it.", "");
        String app = name.equals("open_app") ? args.optString("name").trim().toLowerCase(Locale.ROOT) : name.equals("tap") || name.equals("type_text") || name.equals("read_screen") ? facts.app : "";
        if (!app.isEmpty()) {
            String rule = rules.get(app);
            if ("deny".equals(rule) || denied.contains(app)) // not even its screen is read
                return new Verdict("refused", "refused: the person does not allow OCADE to use " + app + ". Do this part without it, or say it cannot be done.", app);
            if (!name.equals("read_screen") && !"always".equals(rule) && !allowed.contains(app) && !full) return new Verdict("app", "Allow OCADE to use " + app + "?", app);
        }
        String kind = kind(name, args, facts);
        return kind.isEmpty() || allowed.contains("!" + kind) ? OK : new Verdict(kind, "OCADE wants to " + WHAT.get(kind), app);
    }

    /** Remembers the answer for this task. True when the step may run. */
    boolean settle(Verdict question, String decision) {
        boolean yes = decision.equals("allow") || decision.equals("always");
        if (question.kind.equals("app")) {
            (yes ? allowed : denied).add(question.app);
            if (decision.equals("always")) rules.put(question.app, "always");
        } else if (yes && question.kind.equals("blind")) allowed.add("!blind");
        return yes;
    }
}
