package in.ocade.bubble;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Buttons as phones in other languages show them. Words are shared with the Companion: ocade_companion/words.txt. */
public class GuardLanguagesTest {
    @Test public void seriousWordsAreKnown() {
        String[][] all = {{"delete", "நீக்கு"}, {"delete", "తొలగించండి"}, {"delete", "মুছুন"}, {"delete", "કાઢી નાખો"}, {"delete", "ಅಳಿಸಿ"}, {"delete", "ഇല്ലാതാക്കുക"}, {"delete", "ਮਿਟਾਓ"}, {"delete", "حذف کریں"}, {"delete", "हटवा"},
            {"send", "அனுப்பு"}, {"send", "పంపండి"}, {"send", "পাঠান"}, {"send", "Envoyer"}, {"send", "Отправить"}, {"send", "发送"}, {"pay", "ಪಾವತಿಸಿ"}, {"pay", "Jetzt kaufen"}, {"pay", "ख़रीदें"}, {"pay", "購入する"},
            {"admin", "అన్‌ఇన్‌స్టాల్ చేయండి"}, {"admin", "অনুমতি দিন"}, {"admin", "Permitir"}, {"admin", "설치"}, {"delete", "Löschen"}, {"password", "Cambiar la contraseña"}};
        for (String[] one : all) assertEquals(one[1], one[0], Guard.kindOf(one[1]));
    }

    @Test public void ordinaryWordsAreNotInterrupted() {
        for (String label : new String[] {"Settings", "Ordinary", "Believe", "Report a problem", "Cancellation policy", "Video", "Caricature", "सेटिंग", "अगला", "அமைப்புகள்", "Weiter", "Suivant", "下一步"})
            assertEquals(label, "", Guard.kindOf(label));
    }

    @Test public void aLanguageWithoutWordsIsAskedAbout() {
        assertTrue(Guard.unreadable("ลบ", "en")); // Thai text on an English phone
        assertTrue(Guard.unreadable("Usuń", "pl"));
        assertFalse(Guard.unreadable("Settings", "en"));
        assertFalse(Guard.unreadable("सेटिंग", "hi"));
        assertFalse(Guard.unreadable("12:30", "pl"));
    }
}
