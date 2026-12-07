import { describe, it, expect } from "vitest";
import { fieldLabel } from "./finding-presentation";

describe("fieldLabel", () => {
  it("turns snake, kebab and camel case into a readable sentence start", () => {
    expect(fieldLabel("keyword_not_ranked")).toBe("Keyword not ranked");
    expect(fieldLabel("blog-post-draft")).toBe("Blog post draft");
    expect(fieldLabel("monthlyReport")).toBe("Monthly Report");
  });

  it("uses plain-language names for the budget and search-opportunity findings", () => {
    expect(fieldLabel("tier_c_spend_blocked")).toBe("Paid task paused (budget)");
    expect(fieldLabel("search_query_opportunity")).toBe("Search where you could rank higher");
  });

  it("does not return inherited object members for names like constructor", () => {
    expect(fieldLabel("constructor")).toBe("Constructor");
    expect(fieldLabel("toString")).toBe("To String");
    expect(typeof fieldLabel("__proto__")).toBe("string"); // never the Object prototype or a function
  });
});
