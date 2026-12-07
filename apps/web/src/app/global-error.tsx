"use client";

// Last resort: the shell itself failed (it reads the signed-in person from the database). Replaces the whole page,
// so it carries its own html/body and minimal inline styles.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: "12vh auto", maxWidth: 480, padding: "0 24px", lineHeight: 1.5 }}>
        <h1 style={{ fontSize: 22 }}>3EO is temporarily unavailable</h1>
        <p>Something went wrong on our side. Your work is safe. Try again in a moment.</p>
        <button type="button" onClick={reset} style={{ font: "inherit", padding: "8px 14px" }}>Try again</button>
        {error.digest ? <p style={{ color: "#666", fontSize: 13 }}>Reference: {error.digest}</p> : null}
      </body>
    </html>
  );
}
