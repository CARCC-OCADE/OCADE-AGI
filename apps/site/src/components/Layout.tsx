import { Link, NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { Footer } from "./Footer";

export function Layout() {
  const { session } = useAuth();
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <Link to="/" className="brand">
          OCADE
        </Link>
        <nav aria-label="Primary">
          <ul className="nav-list">
            {session && (
              <>
                <li>
                  <NavLink to="/connect">Connect computer</NavLink>
                </li>
                <li>
                  <NavLink to="/task">Tasks</NavLink>
                </li>
              </>
            )}
            <li>
              <NavLink to="/settings">Settings</NavLink>
            </li>
            <li>
              {session ? <NavLink to="/account-settings">Account</NavLink> : <NavLink to="/auth">Sign in</NavLink>}
            </li>
          </ul>
        </nav>
      </header>
      <main id="main" className="site-main" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
    </>
  );
}
