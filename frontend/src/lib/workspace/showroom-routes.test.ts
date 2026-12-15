import { describe, expect, it } from "vitest";
import { moduleAddressOf, ownAddressOf, showroomAddressOf, supplierAddressOf } from "./showroom-routes";

describe("supplierAddressOf", () => {
  it("maps every /b2b address, the dashboard included", () => {
    expect(supplierAddressOf("/b2b")).toBe("/supplier");
    expect(supplierAddressOf("/b2b/catalog/5?x=1")).toBe("/supplier/catalog/5?x=1");
    expect(supplierAddressOf("/b2bx")).toBeNull();
    expect(supplierAddressOf("/supplier")).toBeNull();
    expect(moduleAddressOf("/importer", "/b2b/orders/3")).toBe("/importer/orders/3");
    expect(ownAddressOf("manufacturer", "/b2b")).toBe("/manufacturer");
    expect(ownAddressOf("design_office", "/b2b")).toBe("/engineer");
    expect(ownAddressOf("contractor_company", "/b2b/leads")).toBe("/contractor/leads");
    expect(ownAddressOf("showroom_dealer", "/b2b")).toBe("/showroom/home");
    expect(ownAddressOf(null, "/b2b")).toBeNull();
  });
});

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
