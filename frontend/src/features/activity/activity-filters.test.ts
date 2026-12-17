import { describe, expect, it } from "vitest";

import { activityFilterHref, activityPageHref } from "./activity-filters";

describe("activity filter links", () => {
  it("drops a stale cursor whenever a filter changes", () => {
    const href = activityFilterHref(
      "/supplier",
      {
        family: "rfq",
        from: "2026-09-01",
        to: "2026-09-09",
        before: "stale-opaque-cursor",
      },
      { family: "order" },
    );

    expect(href).toBe("/supplier/activity?family=order&from=2026-09-01&to=2026-09-09");
    expect(href).not.toContain("before=");
  });

  it("keeps validated filters when building an older-page link", () => {
    expect(
      activityPageHref(
        "/supplier",
        { family: "quotation", from: "2026-09-01", to: "2026-09-09" },
        "opaque+/cursor",
      ),
    ).toBe(
      "/supplier/activity?family=quotation&from=2026-09-01&to=2026-09-09&before=opaque%2B%2Fcursor",
    );
  });
});
