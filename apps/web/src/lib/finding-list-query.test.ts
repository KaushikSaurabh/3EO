import { describe, expect, it } from "vitest";
import { findingListQuery } from "./finding-list-query";

describe("finding list defaults", () => {
  it("keeps existing lists open by default while allowing an unfiltered audit view", () => {
    expect(findingListQuery({}).status).toBe("open");
    expect(findingListQuery({}, "all").status).toBe("all");
  });
  it("respects an explicit open filter even when the workspace defaults to all", () => {
    expect(findingListQuery({ status: ["open", "all"] }, "all").status).toBe("open");
    expect(findingListQuery({ status: "resolved" }, "all").status).toBe("resolved");
  });
  it("normalizes invalid input without losing a custom severity filter", () => {
    expect(findingListQuery({ status: "invalid", page: "-2", severity: " warning " }, "all"))
      .toEqual({ status: "all", page: 1, severity: "warning" });
    expect(findingListQuery({ page: "1.5" }).page).toBe(1);
  });
});
