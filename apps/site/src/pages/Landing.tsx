import { useEffect, useState } from "react";
import { Link } from "react-router";
import { clearDeletionNotice, peekDeletionNotice } from "../lib/deletion-notice";

export function Landing() {
  const [notice] = useState(() => peekDeletionNotice());
  // Shown once: the notice is forgotten when the home page is left. StrictMode's extra mount keeps the text it already rendered.
  useEffect(() => () => clearDeletionNotice(), []);
  return (
    <section className="hero">
      {notice ? <p role="status">{notice}</p> : null}
      <h1>Your personal AI agent, on your terms.</h1>
      <p>
        OCADE runs one agent across your computer and the web. Use OCADE Managed models, or bring your own
        provider key. Your tasks can run live while you watch, or in the background.
      </p>
      <div className="actions">
        <Link className="button primary" to="/sign-in">
          Start with OCADE
        </Link>
        <Link className="button" to="/connect">
          Connect a computer
        </Link>
      </div>
    </section>
  );
}
