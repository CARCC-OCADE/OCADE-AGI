import { Link, NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthProvider";

export function Layout() {
  const { session } = useAuth();
  return (
    <>
      <header className="site-header">
        <Link to="/" className="brand">
          OCADE
        </Link>
        <nav aria-label="Primary">
          <ul className="nav-list">
            <li>
              <NavLink to="/connect">Connect computer</NavLink>
            </li>
            <li>
              <NavLink to="/task">Tasks</NavLink>
            </li>
            <li>
              <NavLink to="/settings">Settings</NavLink>
            </li>
            <li>
              {session ? <NavLink to="/account-settings">Account</NavLink> : <NavLink to="/auth">Sign in</NavLink>}
            </li>
          </ul>
        </nav>
      </header>
      <main className="site-main">
        <Outlet />
      </main>
    </>
  );
}
