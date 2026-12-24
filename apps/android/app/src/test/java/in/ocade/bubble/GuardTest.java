package in.ocade.bubble;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

public class GuardTest {
    private static Guard.Facts on(String label) {
        return new Guard.Facts(label, "shop", "", false);
    }

    @Test
    public void seriousStepsAreAskedEveryTimeInTheFreestMode() throws Exception {
        Guard guard = new Guard(new JSONObject().put("shop", "always"), "full");
        String[][] taps = {{"Pay ₹4,999", "pay"}, {"Place your order", "pay"}, {"भुगतान करें", "pay"}, {"Delete chat", "delete"}, {"Send", "send"}, {"Post", "send"}, {"Call", "send"},
            {"Change password", "password"}, {"While using the app", "admin"}, {"Install anyway", "admin"}, {"Turn on", "admin"}};
        for (String[] tap : taps) for (int again = 0; again < 2; again++) {
            Guard.Verdict v = guard.check("tap", new JSONObject().put("index", 1), on(tap[0]));
            assertEquals(tap[0], tap[1], v.kind);
            assertTrue(guard.settle(v, "allow"));
        }
    }

    @Test
    public void ordinaryStepsAreNotInterrupted() throws Exception {
        Guard guard = new Guard(null, "full");
        for (String label : new String[] {"Settings", "Next", "Search", "About phone", "Wi-Fi", "Open"}) assertSame(label, Guard.OK, guard.check("tap", new JSONObject().put("index", 1), on(label)));
        assertSame(Guard.OK, guard.check("read_screen", new JSONObject(), on("")));
        assertSame(Guard.OK, guard.check("press", new JSONObject().put("key", "back"), on("")));
    }

    @Test
    public void appsAreAllowedOnceAlwaysOrDenied() throws Exception {
        Guard guard = new Guard(new JSONObject().put("bank", "deny"), "auto");
        JSONObject tap = new JSONObject().put("index", 1);
        assertEquals("refused", guard.check("open_app", new JSONObject().put("name", "Bank"), on("")).kind);
        assertEquals("refused", guard.check("read_screen", new JSONObject(), new Guard.Facts("", "bank", "", false)).kind); // nor is it read
        assertSame(Guard.OK, guard.check("read_screen", new JSONObject(), on("")));
        Guard.Verdict ask = guard.check("tap", tap, on("Next"));
        assertEquals("app", ask.kind);
        assertTrue(guard.settle(ask, "allow"));
        assertSame(Guard.OK, guard.check("tap", tap, on("Next")));
        Guard other = new Guard(null, "auto");
        assertFalse(other.settle(other.check("tap", tap, on("Next")), "deny"));
        assertEquals("refused", other.check("tap", tap, on("Next")).kind);
    }

    @Test
    public void passwordsAndCodesAreNeverTyped() throws Exception {
        Guard guard = new Guard(null, "full");
        assertEquals("refused", guard.check("type_text", new JSONObject().put("text", "hunter2"), new Guard.Facts("password", "bank", "", true)).kind);
        assertEquals("refused", guard.check("type_text", new JSONObject().put("text", "482913"), on("Enter OTP")).kind);
        assertEquals("refused", guard.check("type_text", new JSONObject().put("text", "4111 1111 1111 1111"), on("Notes")).kind);
        assertSame(Guard.OK, guard.check("type_text", new JSONObject().put("text", "milk and eggs"), on("Notes")));
    }

    @Test
    public void aHiddenSendIsFound() throws Exception {
        Guard guard = new Guard(null, "full");
        Guard.Facts chat = new Guard.Facts("", "chat", "Type a message", false);
        assertEquals("send", guard.check("press", new JSONObject().put("key", "enter"), chat).kind);
        assertEquals("send", guard.check("type_text", new JSONObject().put("text", "my address\n"), chat).kind);
        assertEquals("blind", guard.check("tap", new JSONObject().put("x", 5).put("y", 9), on("")).kind);
    }

    @Test
    public void secretsAreHidden() {
        assertEquals("Your OTP is [hidden one-time code]. Do not share", Secrets.mask("Your OTP is 482913. Do not share"));
        assertEquals("[hidden one-time code] is your verification code", Secrets.mask("482913 is your verification code"));
        assertEquals("card [hidden card number] ok", Secrets.mask("card 4111 1111 1111 1111 ok"));
        assertEquals("password: [hidden password]", Secrets.mask(Secrets.mask("password: hunter2xyz")));
        for (String plain : new String[] {"Call +91 98765 43210", "Order 1234567890123456", "Room 4823"}) assertEquals(plain, Secrets.mask(plain));
    }
}
