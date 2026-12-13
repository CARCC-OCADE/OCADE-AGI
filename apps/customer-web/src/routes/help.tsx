/**
 * Help (`/help`). Reconstructed from `src/routes/help.tsx` (`_ssr/help-CN02GUdv.mjs`).
 * Search reads each entry's question, search words, category and answer text.
 */
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "../components/PublicPage";
import { HELP_CATEGORIES, HELP_ENTRIES } from "../lib/help/faq";

export const Route = createFileRoute("/help")({
  head: () => ({ meta: [{ title: "Help — OCADE" }, { name: "description", content: "Answers about OCADE Chat, JARVIS, devices, billing and privacy." }] }),
  component: HelpPage,
});

const SEARCHABLE = HELP_ENTRIES.map((entry) =>
  `${entry.question} ${entry.words} ${entry.category} ${entry.answer}`.toLowerCase(),
);

function HelpPage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const words = query.trim().toLowerCase();
  const shown = HELP_ENTRIES.filter(
    (entry, at) => (!category || entry.category === category) && (!words || SEARCHABLE[at].includes(words)),
  );

  return (
    <PublicPage title="Help" intro="Short answers, in plain words." backToTop>
      <label htmlFor="help-search" className="sr-only">Search Help</label>
      <input
        id="help-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search Help"
        className="h-11 w-full rounded-xl border border-border/70 bg-transparent px-4 text-sm outline-none focus-visible:border-foreground/40"
      />
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Topics">
        {HELP_CATEGORIES.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setCategory(category === name ? null : name)}
            aria-pressed={category === name}
            className="rounded-full border border-border/70 px-3 py-1 text-[13px] text-muted-foreground hover:text-foreground"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="mt-8 space-y-4">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing matches that. Try a different word.</p>
        ) : (
          shown.map((entry) => (
            <details key={entry.question} className="rounded-lg border border-border/60 p-4">
              <summary className="cursor-pointer text-sm font-medium text-foreground">{entry.question}</summary>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{entry.answer}</p>
            </details>
          ))
        )}
      </div>
    </PublicPage>
  );
}
