import { createBrowserRouter, RouterProvider } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { Account } from "./pages/Account";
import { ConnectComputer } from "./pages/ConnectComputer";
import { Landing } from "./pages/Landing";
import { NotFound } from "./pages/NotFound";
import { SignIn } from "./pages/SignIn";
import { Settings } from "./pages/Settings";
import { TaskPage } from "./pages/Task";

/** Created once, outside React, as react-router recommends for data routers. */
const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Landing /> },
      { path: "sign-in", element: <SignIn /> },
      { path: "account", element: <RequireAuth><Account /></RequireAuth> },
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
