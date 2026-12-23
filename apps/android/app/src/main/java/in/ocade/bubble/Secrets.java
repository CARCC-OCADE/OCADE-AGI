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

    private Secrets() {}

    static String mask(String text) {
        Matcher cards = CARD.matcher(text);
        StringBuffer out = new StringBuffer();
        while (cards.find()) cards.appendReplacement(out, Matcher.quoteReplacement(isCard(cards.group()) ? "[hidden card number]" : cards.group()));
        cards.appendTail(out);
        String s = CVV.matcher(out).replaceAll("$1$2[hidden security code]");
        s = OTP_AFTER.matcher(s).replaceAll("$1[hidden one-time code]");
        s = OTP_BEFORE.matcher(s).replaceAll("[hidden one-time code]$2");
        return PASSWORD.matcher(s).replaceAll("$1[hidden password]");
    }

    static boolean holds(String text) {
        return !mask(text).equals(text);
    }

    static boolean isField(String label) {
        return FIELD.matcher(label).find();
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
