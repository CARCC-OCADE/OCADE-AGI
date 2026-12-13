import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BrandMark } from "./BrandMark";

/**
 * The way in: one centred column on a plain field. Reconstructed from
 * `_ssr/AuthShell-CNcC1ItF.mjs` (`src/components/auth/AuthShell.tsx`).
 */
export function AuthShell({
  children,
  title,
  subtitle,
  footer,
}: {
  children: ReactNode;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-14 items-center px-5">
        <Link to="/" aria-label="OCADE home" className="rounded-md">
          <BrandMark showWordmark />
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          {subtitle ? <p className="mt-2 text-sm leading-6 text-muted-foreground">{subtitle}</p> : null}
          <div className="mt-6">{children}</div>
          {footer ? <div className="mt-6 text-[13px] text-muted-foreground">{footer}</div> : null}
        </div>
      </main>
      <footer className="flex flex-wrap items-center justify-center gap-4 border-t border-border/60 px-5 py-4 text-[13px] text-muted-foreground">
        <Link to="/terms" className="transition-colors hover:text-foreground">Terms</Link>
        <Link to="/privacy" className="transition-colors hover:text-foreground">Privacy</Link>
        <Link to="/help" className="transition-colors hover:text-foreground">Help</Link>
      </footer>
    </div>
  );
}
