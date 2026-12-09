import { describe, expect, it } from "vitest";
import { normalizeSite } from "./brand-admin";
import { pickBrand } from "./tenant-data";

describe("the brand shown is always one the person may open", () => {
  const allowed = [{ id: "oldest" }, { id: "second" }];
  it("shows the remembered brand when it is in their list", () => expect(pickBrand(allowed, "second")).toEqual({ id: "second" }));
  it("ignores a remembered brand that is not in their list", () => {
    for (const forged of ["someone-elses-brand", "", "' or 1=1 --", undefined]) expect(pickBrand(allowed, forged)).toEqual({ id: "oldest" });
  });
  it("shows nothing to a person with no brands, whatever the cookie says", () => expect(pickBrand([], "second")).toBeNull());
});

describe("a brand's website address", () => {
  it.each([
    ["example.com", "https://example.com"],
    ["https://Example.com/some/page?x=1", "https://example.com"],
    ["  http://shop.example.co.in/  ", "http://shop.example.co.in"],
  ])("%s is stored as %s", (input, stored) => expect(normalizeSite(input)).toBe(stored));
  it.each(["", "not a site", "localhost", "http://127.0.0.1", "javascript:alert(1)", "https://user:pass@example.com", "ftp://example.com", "x".repeat(250) + ".com"])("%s is refused", (input) => expect(normalizeSite(input)).toBeNull());
});
