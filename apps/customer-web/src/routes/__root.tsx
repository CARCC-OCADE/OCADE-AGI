/**
 * The document root. Reconstructed from `src/routes/__root.tsx`
 * (`_ssr/router-CbuqDVNT.mjs`, the `Route$22` block and its components).
 *
 * EXCLUDED FROM THIS RECONSTRUCTION (present in the bundle, not rebuilt here): the
 * settings panel provider, the Offline Intelligence bootstrap (service worker,
 * allowance sync, installation), and the JARVIS phone bubble.
 */
import type { ReactNode } from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";
import { needsFullNavigation } from "../lib/security/isolation";
import { markHydrated } from "../lib/hydration";
import { useEffect } from "react";
import { AppearanceProvider } from "../components/AppearanceProvider";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { loadSupabaseClient } from "../integrations/supabase/client";
import { getSupabaseBrowserConfiguration } from "../integrations/supabase/configuration";

/** Applies the saved appearance before React runs, so the first paint has the right theme. */
const THEME_BOOT = `(function(){try{
var d=document.documentElement;var light=false;var hc=false;var rm=false;
try{var raw=localStorage.getItem("ocade:appearance:v1");
if(raw){var p=JSON.parse(raw);light=p&&p.theme==="light";hc=!!(p&&p.highContrast);rm=!!(p&&p.reducedMotion);}}catch(e){}
if(light)d.classList.add("light");
if(hc)d.classList.add("high-contrast");
if(rm)d.classList.add("reduce-motion");
d.style.background=light?"#f1f1f1":"#0a0a0a";
d.style.colorScheme=light?"light":"dark";
}catch(e){}})();`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    if (!needsFullNavigation(window.location.pathname, location.pathname)) return;
    throw redirect({ href: location.href, reloadDocument: true });
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "OCADE" },
      {
        name: "description",
        content: "OCADE by CARCC is an AI chat product: ask Online or Offline, and keep your files in Library.",
      },
      { name: "author", content: "Haans Antoni" },
      { name: "theme-color", content: "#0a0a0a" },
      { name: "apple-mobile-web-app-title", content: "OCADE" },
      { property: "og:title", content: "OCADE" },
      { property: "og:description", content: "OCADE by CARCC. Chat Online or Offline, with your files in Library." },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "OCADE" },
      { property: "og:image", content: "https://ocade.in/brand/ocade-og.png" },
      { name: "robots", content: "index,follow,max-image-preview:large" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preload", href: "/fonts/inter-latin.woff2", as: "font", type: "font/woff2", crossOrigin: "anonymous" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" style={{ background: "#0a0a0a" }} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(markHydrated, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AppearanceProvider>
        <BrowserBootstrap />
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            classNames: {
              toast: "bg-background text-foreground border border-border/70",
              description: "text-muted-foreground",
              actionButton: "bg-primary text-primary-foreground",
            },
          }}
        />
        <ErrorBoundary
          label="OCADE"
          fallback={(retry, message) => (
            <main className="flex min-h-screen items-center justify-center bg-background px-4">
              <div className="max-w-md text-center" role="alert">
                <h1 className="text-lg font-semibold tracking-tight text-foreground">Something stopped working</h1>
                <p className="mt-2 text-sm text-muted-foreground">{message}</p>
                <button
                  onClick={retry}
                  className="mt-6 inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  Try again
                </button>
              </div>
            </main>
          )}
        >
          <Outlet />
        </ErrorBoundary>
      </AppearanceProvider>
    </QueryClientProvider>
  );
}

/** Follows sign-in changes: refetches routes, and forgets cached data when the account changes. */
function BrowserBootstrap() {
  const router = useRouter();

  useEffect(() => {
    if (!getSupabaseBrowserConfiguration().configured) return;
    let signedIn: string | null = null;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    loadSupabaseClient().then((supabase) => {
      if (cancelled) return;
      supabase.auth.getSession().then(({ data }) => {
        if (!cancelled) signedIn = data.session?.user.id ?? null;
      });
      const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
        if (cancelled) return;
        if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
        const nowSignedIn = session?.user.id ?? null;
        if (nowSignedIn === signedIn && event !== "USER_UPDATED") return;
        const previous = signedIn;
        signedIn = nowSignedIn;
        if (previous && previous !== nowSignedIn) router.options.context.queryClient.removeQueries();
        router.invalidate();
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [router]);

  return null;
}

function NotFoundComponent() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-foreground">404</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          This page is not part of OCADE. Your chats and files are where you left them.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Open Chat
        </Link>
      </div>
    </main>
  );
}

function ErrorComponent() {
  const router = useRouter();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center" role="alert">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">Something went wrong on our end. Try again, or go back to Chat.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => router.invalidate()}
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-md border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Open Chat
          </a>
        </div>
      </div>
    </main>
  );
}
