"use client";

// Shown when a page fails to load (for example the database is briefly unreachable). The message is fixed: the
// underlying error text is never put on screen. `digest` is Next's opaque id for matching the server log.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="findings-empty" role="alert">
      <h1>This page could not load</h1>
      <p>Something went wrong on our side. Your work is safe. Try again in a moment.</p>
      <button type="button" onClick={reset} className="findings-button">Try again</button>
      {error.digest ? <p className="finding-muted">Reference: {error.digest}</p> : null}
    </section>
  );
}
