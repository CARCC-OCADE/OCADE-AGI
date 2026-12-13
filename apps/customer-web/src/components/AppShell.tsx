/**
 * Signed-in frame: desktop sidebar, mobile drawer and the workspace. Reconstructed from
 * `_ssr/AppShell-BdyRnEdC.mjs` (source `src/components/AppShell.tsx`).
 *
 * Not reconstructed (their modules are outside this pass): the JARVIS destination, the staff
 * console link (`readMyStaff`), the usage meter (`useCommercialUsage`) and the settings panel
 * (`useSettingsPanel`). The account row keeps the sign-in link and the account initial.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { LibraryBig, Menu, MessageSquare, SquarePen } from "lucide-react";
import { BrandMark } from "./BrandMark";
import { cn } from "../lib/cn";
import { useSession } from "../lib/auth/session";
import { signOutHere } from "../lib/auth/sign-out";

const DESTINATIONS = [
  { to: "/", label: "Chat", icon: MessageSquare },
  { to: "/library", label: "Library", icon: LibraryBig },
] as const;

interface AppShellProps {
  children: ReactNode;
  sidebarExtra?: ReactNode;
}

export function AppShell({ children, sidebarExtra }: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const drawer = useRef<HTMLDivElement>(null);

  // Navigating closes the drawer.
  useEffect(() => setDrawerOpen(false), [pathname]);

  // While the drawer is open: focus it, close it on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    drawer.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a href="#workspace" className="skip-link">
        Skip to content
      </a>

      <Sidebar className="hidden w-64 shrink-0 border-r border-border/60 md:flex" sidebarExtra={sidebarExtra} />

      {drawerOpen ? (
        <div
          ref={drawer}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          tabIndex={-1}
          className="fixed inset-0 z-50 md:hidden"
          onClickCapture={(event) => {
            if ((event.target as HTMLElement).closest("[data-closes-drawer]")) setDrawerOpen(false);
          }}
        >
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/60"
            onClick={() => setDrawerOpen(false)}
          />
          <Sidebar
            className="relative flex h-full w-72 max-w-[85vw] border-r border-border/60 bg-background"
            sidebarExtra={sidebarExtra}
          />
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center gap-2 border-b border-border/60 px-3 md:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Menu className="h-4.5 w-4.5" aria-hidden />
          </button>
          <BrandMark />
        </header>
        <main id="workspace" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

function Sidebar({ className, sidebarExtra }: { className: string; sidebarExtra?: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <aside className={cn("flex-col bg-background/60", className)}>
      <div className="flex h-14 items-center justify-between px-4">
        <Link to="/" aria-label="OCADE home" className="rounded-md p-1">
          <BrandMark />
        </Link>
      </div>

      <nav className="px-3" aria-label="Primary">
        <Link
          to="/"
          className="mb-0.5 flex h-10 items-center gap-3 rounded-lg px-2.5 text-[15px] font-medium text-foreground transition-colors hover:bg-accent"
        >
          <SquarePen className="h-[18px] w-[18px] text-muted-foreground" aria-hidden />
          New chat
        </Link>
        {DESTINATIONS.map(({ to, label, icon: Icon }) => {
          const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "mb-0.5 flex h-10 items-center gap-3 rounded-lg px-2.5 text-[15px] transition-colors",
                active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="ocade-scroll mt-4 min-h-0 flex-1 overflow-y-auto px-3">{sidebarExtra}</div>

      <AccountRow />
    </aside>
  );
}

function AccountRow() {
  const { user, loading } = useSession();
  if (loading) return <div className="h-14 shrink-0 border-t border-border/60" aria-hidden />;
  if (!user) {
    return (
      <div className="shrink-0 border-t border-border/60 p-2">
        <Link
          to="/auth"
          className="flex h-10 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Sign in
        </Link>
      </div>
    );
  }
  const name = user.email ?? "Account";
  const initial = name.trim().charAt(0).toUpperCase() || "O";
  return (
    <div className="shrink-0 border-t border-border/60 p-2">
      <Link to="/account" className="flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-accent">
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-[13px] font-medium text-foreground"
          aria-hidden
        >
          {initial}
        </span>
        <span className="min-w-0 truncate text-sm text-foreground">{name}</span>
      </Link>
      <button
        type="button"
        onClick={() => void signOutHere()}
        className="flex h-9 w-full items-center rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        Sign out
      </button>
    </div>
  );
}
