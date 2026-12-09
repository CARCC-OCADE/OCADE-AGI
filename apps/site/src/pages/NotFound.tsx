import { Link } from "react-router";

export function NotFound() {
  return (
    <section>
      <h1>Page not found</h1>
      <p>
        The page you asked for does not exist. <Link to="/">Go to the home page</Link>.
      </p>
    </section>
  );
}
