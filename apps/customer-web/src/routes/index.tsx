/**
 * `/` is Chat in the deployed app. Chat (`ChatPage`, `_ssr/routes-DdeXwT-J.mjs`, about 2,350 lines)
 * is NOT reconstructed in this pass. This placeholder keeps the route tree complete so the
 * 404 page and sign-in links resolve. See RECONSTRUCTION.md.
 */
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "OCADE" },
      { name: "description", content: "Ask OCADE. Chat Online or Offline, with your files in Library." },
    ],
  }),
  component: ChatPlaceholder,
});

function ChatPlaceholder() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-lg font-semibold text-foreground">Chat is not part of this reconstruction</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The Chat screen is not rebuilt yet. You can read <Link to="/about">About</Link>,{" "}
          <Link to="/pricing">Pricing</Link> and <Link to="/help">Help</Link>, or <Link to="/auth">sign in</Link>.
        </p>
      </div>
    </main>
  );
}
