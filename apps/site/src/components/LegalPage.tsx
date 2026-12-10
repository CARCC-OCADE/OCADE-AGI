import type { ReactNode } from "react";

/** Shown at the top of every legal page until the owner approves the final text. */
export const DRAFT_NOTICE = "DRAFT. Not in force until the owner approves the final legal text.";

/** Frame for a legal document: the draft notice, the title and the body sections. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="legal">
      <p className="draft-notice" role="note">
        {DRAFT_NOTICE}
      </p>
      <h1>{title}</h1>
      <p>Last updated: [LAST UPDATED DATE]</p>
      {children}
    </article>
  );
}
