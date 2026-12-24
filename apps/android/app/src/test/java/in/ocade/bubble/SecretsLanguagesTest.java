package in.ocade.bubble;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** One-time codes and passwords in the languages of words.txt, the same lines as the Companion's test_guard.py. A native speaker has not checked them. */
public class SecretsLanguagesTest {
    private static final String[] CODES = {
        "आपका ओटीपी 482913 है",
        "482913 तुमचा सत्यापन कोड आहे",
        "আপনার যাচাইকরণ কোড ৪৮২৯১৩",
        "உங்கள் சரிபார்ப்புக் குறியீடு: 482913",
        "మీ ధృవీకరణ కోడ్ 482913",
        "તમારો ચકાસણી કોડ 482913 છે",
        "ನಿಮ್ಮ ಪರಿಶೀಲನಾ ಕೋಡ್ 482913",
        "നിങ്ങളുടെ സ്ഥിരീകരണ കോഡ് 482913",
        "ਤੁਹਾਡਾ ਤਸਦੀਕ ਕੋਡ 482913 ਹੈ",
        "آپ کا تصدیقی کوڈ 482913 ہے",
        "Tu código de verificación es 482913",
        "482 913 est votre code de vérification",
        "Ihr Bestätigungscode lautet 482913",
        "Seu código de verificação: 482913",
        "Il tuo codice di verifica è 482913",
        "482913 adalah kode verifikasi Anda",
        "Код подтверждения: 482913. Никому не сообщайте",
        "رمز التحقق الخاص بك هو ٤٨٢٩١٣",
        "【银行】您的验证码是482913，请勿泄露",
        "認証コードは482913です",
        "[은행] 인증번호 482913를 입력하세요"};
    private static final String[] PASSWORDS = {
        "पासवर्ड: hunter2xyz",
        "संकेतशब्द: hunter2xyz",
        "পাসওয়ার্ড: hunter2xyz",
        "கடவுச்சொல்: hunter2xyz",
        "పాస్‌వర్డ్: hunter2xyz",
        "પાસવર્ડ: hunter2xyz",
        "ಪಾಸ್‌ವರ್ಡ್: hunter2xyz",
        "പാസ്‌വേഡ്: hunter2xyz",
        "ਪਾਸਵਰਡ: hunter2xyz",
        "پاس ورڈ: hunter2xyz",
        "La contraseña es hunter2xyz",
        "Mot de passe : hunter2xyz",
        "Passwort: hunter2xyz",
        "Senha: hunter2xyz",
        "Codice PIN: hunter2xyz",
        "Kata sandi: hunter2xyz",
        "Пароль: hunter2xyz",
        "كلمة المرور: hunter2xyz",
        "密码：hunter2xyz",
        "パスワードはhunter2xyz",
        "비밀번호: hunter2xyz"};
    private static final String[] FIELDS = {
        "Contraseña",
        "MOT DE PASSE",
        "Mot de passe à usage unique",
        "Code d’accès",
        "Kennwort",
        "Senha",
        "Código de segurança",
        "Codice di verifica",
        "Kata sandi baru",
        "Пароль",
        "Код из СМС: код подтверждения",
        "كلمة المرور",
        "输入验证码",
        "確認コード",
        "暗証番号",
        "인증번호 입력",
        "비밀번호",
        "कूटशब्द या पासवर्ड",
        "कार्ड नंबर",
        "কার্ড নম্বর",
        "Número de tarjeta",
        "Kreditkarte",
        "پاس ورڈ",
        "யுபிஐ பின்"};
    private static final String[] ORDINARY = {
        "Código postal: 482913",
        "La contraseña es obligatoria",
        "Passwort ist falsch",
        "Ihre Rechnung 2026-4711",
        "पिन कोड: 110001",
        "Bestellnummer 482913",
        "Senhor 4829",
        "Заказ 482913 готов",
        "订单号 482913",
        "電話 0312345678",
        "주문번호 482913"};

    @Test public void codesAreHidden() {
        for (String text : CODES) check(text, "[hidden one-time code]");
    }

    @Test public void passwordsAreHidden() {
        for (String text : PASSWORDS) check(text, "[hidden password]");
    }

    private static void check(String text, String kind) {
        String masked = Secrets.mask(text);
        assertTrue(masked, masked.contains(kind));
        assertFalse(masked, masked.contains("hunter2") || masked.chars().anyMatch(Character::isDigit));
        assertEquals(masked, Secrets.mask(masked));
        assertTrue(text, Secrets.holds(text));
    }

    @Test public void fieldsAreKnown() {
        for (String label : FIELDS) assertTrue(label, Secrets.isField(label));
    }

    @Test public void ordinaryTextStays() {
        for (String text : ORDINARY) assertEquals(text, Secrets.mask(text));
        assertFalse(Secrets.isField("Código postal"));
    }
}
