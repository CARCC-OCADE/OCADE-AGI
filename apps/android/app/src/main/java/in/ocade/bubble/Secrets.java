package in.ocade.bubble;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Passwords, one-time codes and card numbers are hidden on the phone, before anything is sent (as in the Companion). */
final class Secrets {
    private static final int I = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final String OTP = "(?:otp|one[- ]?time (?:pass(?:word|code)?|code|pin)|verification code|security code|login code|sign[- ]?in code|confirmation code|2fa|two[- ]factor|passcode|ओटीपी|सत्यापन कोड)";
    private static final Pattern CARD = Pattern.compile("(?<![\\w-])(?:\\d[ -]?){12,18}\\d(?![\\w-])");
    private static final Pattern CVV = Pattern.compile("\\b(cvv2?|cvc2?|security code)\\b(\\W{0,12}?)(\\d{3,4})\\b", I);
    private static final Pattern OTP_AFTER = Pattern.compile("(" + OTP + "[^\\d\\n]{0,40}?)((?:\\d[ -]?){3,7}\\d)(?!\\d)", I);
    private static final Pattern OTP_BEFORE = Pattern.compile("(?<!\\d)((?:\\d[ -]?){3,7}\\d)([^\\d\\n]{0,30}?" + OTP + ")", I);
    private static final Pattern PASSWORD = Pattern.compile("(\\b(?:pass(?:word|wd|phrase|code)?|pwd|pin|secret|पासवर्ड)\\s*(?:is\\s+|[:=]\\s*))(?!\\[hidden)(\\S{4,})", I);
    private static final Pattern FIELD = Pattern.compile("pass(word|code|phrase)|\\bpwd\\b|\\bpin\\b|\\botp\\b|one[- ]?time|verification code|security code|\\bcv[vc]2?\\b|card (number|no)|credit card|debit card|पासवर्ड|ओटीपी|कार्ड नंबर", I);

    // The same in the other languages (words.txt), matched on the plain spelling of the text; as in the Companion's secrets.py.
    private static final String CODE = Guard.WORDS.get("code").pattern(), SECRET = Guard.WORDS.get("secret").pattern();
    private static final Pattern CODE_AFTER = Pattern.compile("(?:" + CODE + ")[^\\d\\n]{0,40}?((?:\\d[ -]?){3,7}\\d)(?!\\d)");
    private static final Pattern CODE_BEFORE = Pattern.compile("(?<!\\d)((?:\\d[ -]?){3,7}\\d)(?=[^\\d\\n]{0,30}?(?:" + CODE + "))");
    /** "Passwort: x", or "Passwort ist x1" when the value has a digit: "Passwort ist falsch" stays. */
    private static final Pattern SECRET_AFTER = Pattern.compile("(?:" + SECRET + ")[^\\s:=\uff1a\\d]{0,8}\\s*(?:[:=\uff1a]\\s*|(?:(?<![\\p{L}\\p{M}])(?:es|est|ist|e\u0301|e\u0300|adalah|هو|هي|है|आहे)\\s+|[是为為はは]\\s*)(?=\\S*\\d))(?!\\[hidden)([^\\s\"',;]{4,})");

    private Secrets() {}

    /** Hides what the pattern's group stands for, in the text as it was written. */
    private static String hide(String text, String kind, Pattern pattern, String hidden) {
        StringBuilder spelled = new StringBuilder();
        int[] at = new int[text.length() * 4 + 4]; // where each letter of the plain spelling stands in the text
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            String plain = c < 0x80 ? String.valueOf(Character.toLowerCase(c)) : Guard.plain(String.valueOf(c));
            for (int j = 0; j < plain.length(); j++) {
                if (spelled.length() == at.length) at = java.util.Arrays.copyOf(at, at.length * 2);
                at[spelled.length()] = i;
                spelled.append(plain.charAt(j));
            }
        }
        String all = spelled.toString();
        if (Guard.STEMS.get(kind).stream().noneMatch(all::contains)) return text;
        StringBuilder out = new StringBuilder();
        int from = 0;
        for (Matcher m = pattern.matcher(all); m.find(); from = at[m.end(1) - 1] + 1) out.append(text, from, at[m.start(1)]).append(hidden);
        return out.append(text.substring(from)).toString();
    }

    static String mask(String text) {
        Matcher cards = CARD.matcher(text);
        StringBuffer out = new StringBuffer();
        while (cards.find()) cards.appendReplacement(out, Matcher.quoteReplacement(isCard(cards.group()) ? "[hidden card number]" : cards.group()));
        cards.appendTail(out);
        String s = CVV.matcher(out).replaceAll("$1$2[hidden security code]");
        s = OTP_AFTER.matcher(s).replaceAll("$1[hidden one-time code]");
        s = OTP_BEFORE.matcher(s).replaceAll("[hidden one-time code]$2");
        s = PASSWORD.matcher(s).replaceAll("$1[hidden password]");
        s = hide(hide(s, "code", CODE_AFTER, "[hidden one-time code]"), "code", CODE_BEFORE, "[hidden one-time code]");
        return hide(s, "secret", SECRET_AFTER, "[hidden password]");
    }

    static boolean holds(String text) {
        return !mask(text).equals(text);
    }

    static boolean isField(String label) {
        String plain = Guard.plain(label);
        return FIELD.matcher(label).find() || Guard.WORDS.get("code").matcher(plain).find() || Guard.WORDS.get("secret").matcher(plain).find() || Guard.WORDS.get("card").matcher(plain).find();
    }

    private static boolean isCard(String text) {
        String digits = text.replaceAll("\\D", "");
        if (digits.length() < 13 || digits.length() > 19 || "23456".indexOf(digits.charAt(0)) < 0) return false;
        int sum = 0;
        for (int i = 0; i < digits.length(); i++) {
            int n = (digits.charAt(digits.length() - 1 - i) - '0') * (i % 2 + 1);
            sum += n > 9 ? n - 9 : n;
        }
        return sum % 10 == 0;
    }
}
