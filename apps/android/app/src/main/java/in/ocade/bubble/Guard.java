package in.ocade.bubble;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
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
        {"pay", Pattern.compile("\\b(pay|payment|buy|purchase|order now|place (your )?order|checkout|subscribe|donate|transfer|send money|add funds|withdraw|bid|proceed to pay|recharge)\\b", I)},
        {"delete", Pattern.compile("\\b(delete|remove|erase|discard|clear all|clear data|clear storage|unsubscribe|deactivate|move to (trash|bin)|block|reset)\\b", I)},
        {"send", Pattern.compile("\\b(send|reply|post|publish|tweet|share|submit|forward|invite|comment|upload|call|dial)\\b", I)},
    };
    /** The same words in the other languages: words.txt, shared with the Companion. Without it the app does not start. */
    static final Map<String, Pattern> WORDS = new HashMap<>();
    /** The bare words: looking for them is far faster than the patterns, and most texts hold none. */
    static final Map<String, java.util.List<String>> STEMS = new HashMap<>();
    private static final Set<String> LANGUAGES = new HashSet<>(java.util.Collections.singleton("en"));
    static {
        Map<String, StringBuilder> all = new HashMap<>();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(Guard.class.getResourceAsStream("/words.txt"), StandardCharsets.UTF_8))) {
            for (String line; (line = in.readLine()) != null; ) {
                if (line.isEmpty() || line.startsWith("#")) continue;
                String[] part = line.split(" ", 3);
                LANGUAGES.add(part[1]);
                String start = part[1].matches("zh|ja|ko") ? "" : "(?:^|[^\\p{L}\\p{M}\\p{N}_])";
                StringBuilder words = all.computeIfAbsent(part[0], k -> new StringBuilder());
                for (String word : part[2].split("\\|")) {
                    boolean whole = word.endsWith(".");
                    String stem = plain(whole ? word.substring(0, word.length() - 1) : word);
                    STEMS.computeIfAbsent(part[0], k -> new java.util.ArrayList<>()).add(stem);
                    words.append(words.length() > 0 ? "|" : "").append(start).append(Pattern.quote(stem)).append(whole ? "(?!\\p{L})" : "");
                }
            }
        } catch (IOException e) {
            throw new ExceptionInInitializerError(e);
        }
        for (Map.Entry<String, StringBuilder> kind : all.entrySet()) WORDS.put(kind.getKey(), Pattern.compile(kind.getValue().toString()));
    }
    private static final Pattern COMPOSE = Pattern.compile("message|reply|comment|compose|chat|type here|write a|post", I);
    private static final Map<String, String> WHAT = new HashMap<>();
    static {
        WHAT.put("pay", "make a payment");
        WHAT.put("delete", "delete or discard something");
        WHAT.put("send", "send or publish something");
        WHAT.put("password", "change a password");
        WHAT.put("admin", "give a permission or change a system setting");
        WHAT.put("blind", "press a place on the screen that it cannot name");
        WHAT.put("language", "press buttons in a language whose words for paying, sending and deleting it does not know");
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

    /** One spelling for words that are written in several: no joiners or dots under letters, one sign for nasal vowels, one
     * apostrophe, and digits of every script as 0 to 9. */
    static String plain(String text) {
        String spelled = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("[\u200c\u200d\u093c\u09bc\u0a3c\u0abc]", "").replace('\u0901', '\u0902').replace('\u2019', '\'').toLowerCase(Locale.ROOT);
        StringBuilder out = new StringBuilder(spelled.length());
        for (int i = 0; i < spelled.length(); i++) out.append(Character.isDigit(spelled.charAt(i)) ? (char) ('0' + Character.digit(spelled.charAt(i), 10)) : spelled.charAt(i));
        return out.toString();
    }

    static String kindOf(String label) {
        String plain = plain(label);
        for (Object[] kind : KINDS) if (((Pattern) kind[1]).matcher(label).find() || WORDS.get((String) kind[0]).matcher(plain).find()) return (String) kind[0];
        return "";
    }

    /** True for a button whose words OCADE has no list for, so it cannot tell a serious one from an ordinary one. */
    static boolean unreadable(String label, String language) {
        if (label.codePoints().noneMatch(Character::isLetter)) return false;
        return !LANGUAGES.contains(language.equals("in") ? "id" : language) || label.codePoints().filter(Character::isLetter).anyMatch(c -> {
            switch (Character.UnicodeScript.of(c)) {
                case COMMON: case INHERITED: case LATIN: case CYRILLIC: case ARABIC: case HAN: case HIRAGANA: case KATAKANA: case HANGUL:
                case DEVANAGARI: case BENGALI: case TAMIL: case TELUGU: case GUJARATI: case KANNADA: case MALAYALAM: case GURMUKHI:
                    return false;
                default:
                    return true;
            }
        });
    }

    static String kind(String name, JSONObject args, Facts facts) {
        switch (name) {
            case "tap":
                if (facts.label.isEmpty()) return args.has("index") ? "" : "blind";
                String known = kindOf(facts.label);
                return known.isEmpty() && unreadable(facts.label, Locale.getDefault().getLanguage()) ? "language" : known;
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
        } else if (yes && (question.kind.equals("blind") || question.kind.equals("language"))) allowed.add("!" + question.kind);
        return yes;
    }
}
