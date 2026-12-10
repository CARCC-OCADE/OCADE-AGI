import { Link } from "react-router";
import { LegalPage } from "../components/LegalPage";

/**
 * Describes what the OCADE site and account store, as the code does today. Items the owner
 * has not decided are bracketed placeholders, not promises. Do not replace a placeholder
 * with a commitment without the owner's approval.
 */
export function Privacy() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        This policy describes the personal data the OCADE site and account handle. The controller is
        [OWNER LEGAL NAME]. Questions about this policy go to [CONTACT EMAIL TO CONFIRM].
      </p>

      <h2>1. What we collect</h2>
      <ul>
        <li>
          <strong>Account.</strong> Your email address, and the sign-in method you chose: Google sign-in, or a one-time
          code sent to your email address.
        </li>
        <li>
          <strong>Sign-in sessions.</strong> For each session, when it started, when it was last seen, when it expires,
          the browser user-agent string and the IP address. The account page lists these, and you can end a session
          there.
        </li>
        <li>
          <strong>Computer pairing.</strong> When you pair a computer, we keep the device name, its platform and when it
          was last seen. Pairing codes and device tokens are stored only as one-way SHA-256 digests, never as plain
          text.
        </li>
        <li>
          <strong>Tasks.</strong> The text of each task you send to a paired computer, and its status (for example
          queued, running, completed or failed).
        </li>
        <li>
          <strong>Usage.</strong> Counts of your model usage, used to apply your plan's limits and to show your usage.
        </li>
        <li>
          <strong>Your own provider key.</strong> If you add a key for your own model provider, it is stored encrypted in
          Supabase Vault. The site shows only its last four characters, and never the full key.
        </li>
        <li>
          <strong>Browser storage.</strong> The site keeps your sign-in session in your browser's local storage, and a
          short-lived account deletion notice in session storage. The site code sets no first-party cookies.
        </li>
      </ul>

      <h2>2. How we use it</h2>
      <p>
        We use this data to sign you in, to run the features you use (including pairing a computer and sending it
        tasks), to apply plan limits, and to show your sessions.
      </p>

      <h2>3. Who else handles it</h2>
      <ul>
        <li>
          <strong>Supabase</strong> provides authentication, the database and file storage.
        </li>
        <li>
          <strong>Cloudflare</strong> hosts the site and the account service.
        </li>
        <li>
          <strong>Google</strong> receives your sign-in request only when you choose Google sign-in.
        </li>
        <li>
          <strong>Email delivery</strong> for one-time sign-in codes is handled through [EMAIL SENDER TO CONFIRM].
        </li>
        <li>
          <strong>Model providers.</strong> With OCADE Managed models, your model requests are routed to
          [MODEL PROVIDERS TO CONFIRM]. With your own key, requests go to the provider that key belongs to. No model
          provider receives your data unless you use managed routing or your own key.
        </li>
        <li>[CLOUDFLARE ANALYTICS USE ON THE DEPLOYED SITE TO CONFIRM]</li>
      </ul>

      <h2>4. How long we keep it, and deletion</h2>
      <p>
        You can delete your account from the account page by typing DELETE to confirm. When you confirm, OCADE does
        these things at once:
      </p>
      <ul>
        <li>ends all of your sign-in sessions;</li>
        <li>revokes your paired computers and their device tokens;</li>
        <li>deletes your saved provider key.</li>
      </ul>
      <p>
        Your account is then scheduled for removal. A 24-hour grace period starts from your request, and the site then
        shows the date after which your data is removed. [PURGE SCHEDULE, BACKUP RETENTION AND PURGED DATA CATEGORIES TO
        CONFIRM]
      </p>
      <p>[RETENTION PERIODS FOR TASKS, USAGE AND SESSION RECORDS TO CONFIRM]</p>

      <h2>5. Your rights</h2>
      <ul>
        <li>
          <strong>Access.</strong> You can see your sessions and whether a provider key is saved, on the{" "}
          <Link to="/account-settings">account page</Link> and the <Link to="/settings">settings page</Link>. Your usage
          is on the <a href="/account">usage page</a>.
        </li>
        <li>
          <strong>Correction and removal.</strong> You can remove your saved provider key on the{" "}
          <Link to="/settings">settings page</Link>, and end any session on the{" "}
          <Link to="/account-settings">account page</Link>.
        </li>
        <li>
          <strong>Deletion.</strong> You can delete your account from the <Link to="/account-settings">account page</Link>.
        </li>
        <li>
          <strong>Other requests.</strong> For a copy of data not shown on those pages, or any other request, write to
          [CONTACT EMAIL TO CONFIRM]. [RIGHTS UNDER APPLICABLE LAW AND HOW TO EXERCISE THEM TO CONFIRM]
        </li>
      </ul>

      <h2>6. Children, transfers and changes</h2>
      <p>
        [AGE REQUIREMENT, INTERNATIONAL TRANSFERS AND HOW WE NOTIFY CHANGES TO THIS POLICY TO CONFIRM]
      </p>
    </LegalPage>
  );
}
