import { describe, expect, it } from "vitest";
import { showroomAddressOf } from "./showroom-routes";

describe("showroomAddressOf", () => {
  it("moves a module page, its detail pages and its query to /showroom", () => {
    expect(showroomAddressOf("/b2b/rfqs")).toBe("/showroom/rfqs");
    expect(showroomAddressOf("/b2b/rfqs/123/edit?view=sent")).toBe("/showroom/rfqs/123/edit?view=sent");
    expect(showroomAddressOf("/b2b/follow-ups/9")).toBe("/showroom/follow-ups/9");
    expect(showroomAddressOf("/b2b/catalog/5")).toBe("/showroom/catalog/5");
    expect(showroomAddressOf("/b2b/offers/3")).toBe("/showroom/offers/3");
  });
  it("leaves everything else alone", () => {
    expect(showroomAddressOf("/b2b")).toBeNull();
    expect(showroomAddressOf("/b2b/buyers")).toBeNull();
    expect(showroomAddressOf("/b2b/rfqsx")).toBeNull();
    expect(showroomAddressOf("/showroom/rfqs")).toBeNull();
    expect(showroomAddressOf(null)).toBeNull();
  });
});
