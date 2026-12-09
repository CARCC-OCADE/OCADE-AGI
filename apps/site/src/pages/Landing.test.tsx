// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { Landing } from "./Landing";

afterEach(cleanup);

describe("Landing", () => {
  it("states the product promise in the main heading", () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Your personal AI agent, on your terms." })).toBeTruthy();
  });

  it("links to sign-in and to connecting a computer", () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Start with OCADE" }).getAttribute("href")).toBe("/sign-in");
    expect(screen.getByRole("link", { name: "Connect a computer" }).getAttribute("href")).toBe("/connect");
  });
});
