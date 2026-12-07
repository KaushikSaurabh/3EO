import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ErrorPage from "./error";
import GlobalError from "./global-error";
import NotFound from "./not-found";

const secret = new Error("connect ECONNREFUSED postgres://user:hunter2@db.internal:5432") as Error & { digest?: string };
secret.digest = "abc123";

describe("error and not-found pages", () => {
  it("the page error shows a fixed message and a reference, never the error text", () => {
    const html = renderToStaticMarkup(<ErrorPage error={secret} reset={() => {}} />);
    expect(html).toContain("This page could not load");
    expect(html).toContain("Reference: abc123");
    expect(html).toContain("Try again");
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("ECONNREFUSED");
  });

  it("the global error page is a complete document and also hides the error text", () => {
    const html = renderToStaticMarkup(<GlobalError error={secret} reset={() => {}} />);
    expect(html).toContain("<html");
    expect(html).toContain("<body");
    expect(html).toContain("temporarily unavailable");
    expect(html).not.toContain("hunter2");
  });

  it("an error without a digest shows no reference line", () => {
    expect(renderToStaticMarkup(<ErrorPage error={new Error("x")} reset={() => {}} />)).not.toContain("Reference:");
  });

  it("not found points back to the overview", () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("Page not found");
    expect(html).toContain('href="/"');
  });
});
