import type { ComponentType } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { Landing } from "./pages/Landing";
import { NotFound } from "./pages/NotFound";

/**
 * Created once, outside React, as react-router recommends for data routers.
 * /account is not a site route: ocade.in/account/* belongs to the ocade-account worker.
 */
const router = createBrowserRouter([
  {
    element: <Layout />,
    HydrateFallback: () => <p role="status">Loading...</p>,
    children: [
      { index: true, element: <Landing /> },
      { path: "auth", lazy: async () => ({ Component: (await import("./pages/SignIn")).SignIn }) },
      { path: "auth/callback", lazy: async () => ({ Component: (await import("./pages/AuthCallback")).AuthCallback }) },
      { path: "auth/verify", lazy: async () => ({ Component: (await import("./pages/VerifyCode")).VerifyCode }) },
      { path: "reset-password", lazy: async () => ({ Component: (await import("./pages/ResetPassword")).ResetPasswordRequest }) },
      // The reset email links here; the redirect target must also be on the Supabase allow-list.
      { path: "reset-password/update", lazy: async () => ({ Component: (await import("./pages/ResetPassword")).ResetPasswordUpdate }) },
      { path: "privacy", lazy: async () => ({ Component: (await import("./pages/Privacy")).Privacy }) },
      { path: "terms", lazy: async () => ({ Component: (await import("./pages/Terms")).Terms }) },
      { path: "sign-in", lazy: async () => ({ Component: (await import("./pages/SignIn")).SignIn }) },
      { path: "account-settings", lazy: async () => guarded((await import("./pages/Account")).Account) },
      { path: "security", lazy: async () => guarded((await import("./pages/TwoFactor")).TwoFactor) },
      { path: "connect", lazy: async () => guarded((await import("./pages/ConnectComputer")).ConnectComputer) },
      { path: "task", lazy: async () => guarded((await import("./pages/Task")).TaskPage) },
      { path: "settings", lazy: async () => guarded((await import("./pages/Settings")).Settings) },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

/** Route module for a signed-in page: the lazily loaded page always renders behind RequireAuth. */
function guarded(Page: ComponentType) {
  return { Component: () => <RequireAuth><Page /></RequireAuth> };
}

export function App() {
  return <RouterProvider router={router} />;
}
