import { Link } from "react-router";

export function Footer() {
  return (
    <footer className="site-footer">
      <nav aria-label="Legal">
        <ul className="nav-list">
          <li>
            <Link to="/privacy">Privacy</Link>
          </li>
          <li>
            <Link to="/terms">Terms</Link>
          </li>
        </ul>
      </nav>
    </footer>
  );
}
