package in.ocade.bubble;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/** The words on Android's own buttons on a phone in Hindi. In English each of these is asked every single time. */
public class GuardHindiTest {
    private static void is(String kind, String label) {
        assertEquals(label, kind, Guard.kindOf(label));
    }

    @Test public void delete() { is("delete", "हटाएं"); is("delete", "मिटाएं"); }
    @Test public void send() { is("send", "भेजें"); }
    @Test public void uninstall() { is("admin", "अनइंस्टॉल करें"); }
    @Test public void install() { is("admin", "इंस्टॉल करें"); }
    @Test public void allowPermission() { is("admin", "अनुमति दें"); }
    @Test public void onlyThisTime() { is("admin", "सिर्फ़ इस बार"); }
    @Test public void share() { is("send", "शेयर करें"); }
    @Test public void reset() { is("delete", "रीसेट करें"); }
    @Test public void deleteSpelledWithChandrabindu() { is("delete", "हटाएँ"); is("delete", "मिटाएँ"); }
}
