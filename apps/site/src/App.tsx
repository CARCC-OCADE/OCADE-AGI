import { createBrowserRouter, RouterProvider } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { Account } from "./pages/Account";
import { AuthCallback } from "./pages/AuthCallback";
import { ConnectComputer } from "./pages/ConnectComputer";
import { Landing } from "./pages/Landing";
import { NotFound } from "./pages/NotFound";
import { ResetPasswordRequest, ResetPasswordUpdate } from "./pages/ResetPassword";
import { Privacy } from "./pages/Privacy";
import { SignIn } from "./pages/SignIn";
import { Settings } from "./pages/Settings";
import { TaskPage } from "./pages/Task";
import { Terms } from "./pages/Terms";
import { TwoFactor } from "./pages/TwoFactor";
import { VerifyCode } from "./pages/VerifyCode";

/**
 * Created once, outside React, as react-router recommends for data routers.
 * /account is not a site route: ocade.in/account/* belongs to the ocade-account worker.
 */
const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Landing /> },
      { path: "auth", element: <SignIn /> },
      { path: "auth/callback", element: <AuthCallback /> },
      { path: "auth/verify", element: <VerifyCode /> },
      { path: "reset-password", element: <ResetPasswordRequest /> },
      // The reset email links here; the redirect target must also be on the Supabase allow-list.
      { path: "reset-password/update", element: <ResetPasswordUpdate /> },
      { path: "privacy", element: <Privacy /> },
      { path: "terms", element: <Terms /> },
      { path: "sign-in", element: <SignIn /> },
      { path: "account-settings", element: <RequireAuth><Account /></RequireAuth> },
      { path: "security", element: <RequireAuth><TwoFactor /></RequireAuth> },
      { path: "connect", element: <RequireAuth><ConnectComputer /></RequireAuth> },
      { path: "task", element: <RequireAuth><TaskPage /></RequireAuth> },
      { path: "settings", element: <RequireAuth><Settings /></RequireAuth> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
