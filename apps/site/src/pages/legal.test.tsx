// @vitest-environment jsdom
import { type ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { Footer } from "../components/Footer";
import { Privacy } from "./Privacy";
import { Terms } from "./Terms";

/**
 * Legal pages are drafts until the owner approves the text. Each page must say so at the
 * top, and each undecided commitment must stay a bracketed placeholder, not a promise.
 */

const DRAFT_BANNER = "DRAFT. Not in force until the owner approves the final legal text.";

afterEach(cleanup);

function renderInRouter(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

const LEGAL_PAGES: Array<{ name: string; ui: () => ReactElement; placeholders: string[] }> = [
  {
    name: "privacy",
    ui: () => <Privacy />,
    placeholders: [
      "[OWNER LEGAL NAME]",
      "[CONTACT EMAIL TO CONFIRM]",
      "[LAST UPDATED DATE]",
      "[PURGE SCHEDULE, BACKUP RETENTION AND PURGED DATA CATEGORIES TO CONFIRM]",
      "[MODEL PROVIDERS TO CONFIRM]",
    ],
  },
  {
    name: "terms",
    ui: () => <Terms />,
    placeholders: [
      "[OWNER LEGAL NAME]",
      "[CONTACT EMAIL TO CONFIRM]",
      "[LAST UPDATED DATE]",
      "[WARRANTY, AVAILABILITY AND LIABILITY TERMS TO CONFIRM]",
      "[GOVERNING LAW AND DISPUTE RESOLUTION TO CONFIRM]",
    ],
  },
];

describe.each(LEGAL_PAGES)("$name page", ({ ui, placeholders }) => {
  it("shows the draft banner at the top of the document", () => {
    const { container } = renderInRouter(ui());
    const banner = screen.getByRole("note");
    expect(banner.textContent).toBe(DRAFT_BANNER);
    const article = container.querySelector("article");
    expect(article?.firstElementChild).toBe(banner);
  });

  it("renders each placeholder as bracketed text", () => {
    const { container } = renderInRouter(ui());
    const text = container.textContent ?? "";
    for (const placeholder of placeholders) {
      expect(text, `missing placeholder ${placeholder}`).toContain(placeholder);
    }
  });

  it("makes no uptime, SLA or certification claim", () => {
    const { container } = renderInRouter(ui());
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b(uptime|sla|service levels?|certified|certification|iso 27001|soc 2)\b/i);
  });
});

describe("footer", () => {
  it("links to the privacy and terms pages from a labelled navigation region", () => {
    renderInRouter(<Footer />);
    const legal = screen.getByRole("navigation", { name: "Legal" });
    expect(within(legal).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(within(legal).getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
  });
});
