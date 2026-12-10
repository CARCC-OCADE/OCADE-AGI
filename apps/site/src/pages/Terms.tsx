import { Link } from "react-router";
import { LegalPage } from "../components/LegalPage";

/**
 * Terms for the OCADE site and account. Commercial terms (plans, prices, liability,
 * governing law) are owner decisions and stay as bracketed placeholders.
 */
export function Terms() {
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms govern your use of OCADE at ocade.in. The provider is [OWNER LEGAL NAME]. Questions go to
        [CONTACT EMAIL TO CONFIRM]. How we handle your data is set out in our <Link to="/privacy">privacy policy</Link>.
      </p>

      <h2>1. The service</h2>
      <p>
        OCADE runs one agent across a computer you pair and the web. Tasks you send can run on a paired computer, and
        models can come from OCADE Managed or from a provider key you supply.
      </p>

      <h2>2. Your account</h2>
      <p>
        You sign in with Google or with a one-time code sent to your email address. You are responsible for activity in
        your account, including your sessions and the computers you pair. [ELIGIBILITY AND AGE REQUIREMENT TO CONFIRM]
      </p>

      <h2>3. Tasks and paired computers</h2>
      <p>
        You are responsible for the tasks you send to a paired computer and for what they do there.
      </p>

      <h2>4. Usage limits and plans</h2>
      <p>
        Your model usage is counted and limited by your plan. [PLANS, PRICES AND USAGE LIMITS TO CONFIRM]
      </p>

      <h2>5. Your own provider key</h2>
      <p>
        If you add a key for your own model provider, you are responsible for it and for that provider's terms. We store
        it encrypted and show only its last four characters. You can remove it on the{" "}
        <Link to="/settings">settings page</Link>. [PROVIDER BILLING TO CONFIRM]
      </p>

      <h2>6. Acceptable use</h2>
      <p>[ACCEPTABLE USE RULES TO CONFIRM]</p>

      <h2>7. Ending your use</h2>
      <p>
        You can delete your account from the <Link to="/account-settings">account page</Link>. [SUSPENSION AND
        TERMINATION BY THE PROVIDER TO CONFIRM]
      </p>

      <h2>8. Warranties and liability</h2>
      <p>[WARRANTY, AVAILABILITY AND LIABILITY TERMS TO CONFIRM]</p>

      <h2>9. Changes to these terms</h2>
      <p>[HOW CHANGES ARE NOTIFIED AND WHEN THEY TAKE EFFECT TO CONFIRM]</p>

      <h2>10. Governing law and disputes</h2>
      <p>[GOVERNING LAW AND DISPUTE RESOLUTION TO CONFIRM]</p>
    </LegalPage>
  );
}
