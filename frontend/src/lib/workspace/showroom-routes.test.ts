import { describe, expect, it } from "vitest";
import { allModulePaths, moduleEquivalentOf, ownModuleOf } from "./showroom-routes";

describe("ownModuleOf", () => {
  it("gives each business type its own module and a Showroom none", () => {
    expect(ownModuleOf("supplier")).toBe("/supplier");
    expect(ownModuleOf("engineer")).toBe("/engineer");
    expect(ownModuleOf("contractor")).toBe("/contractor");
    expect(ownModuleOf("showroom_dealer")).toBeNull();
    expect(ownModuleOf(null)).toBeNull();
  });
});

describe("allModulePaths", () => {
  it("covers every module root", () => {
    expect(allModulePaths("/settings")).toContain("/showroom/settings");
    expect(allModulePaths("/settings")).toContain("/engineer/settings");
  });
});

describe("moduleEquivalentOf: an old /showroom address, opened by another account type", () => {
  const owners = ["supplier", "manufacturer", "importer", "engineer"] as const;

  it.each(owners)("keeps a %s on the same page of its own module", (type) => {
    expect(moduleEquivalentOf("/showroom/my-products", type)).toBe(`/${type}/my-products`);
    expect(moduleEquivalentOf("/showroom/my-products/new", type)).toBe(`/${type}/my-products/new`);
    expect(moduleEquivalentOf("/showroom/my-products/abc/edit?created=1", type)).toBe(`/${type}/my-products/abc/edit?created=1`);
    expect(moduleEquivalentOf("/showroom/my-offers/abc/edit", type)).toBe(`/${type}/my-offers/abc/edit`);
    expect(moduleEquivalentOf("/showroom/settings?section=team", type)).toBe(`/${type}/settings?section=team`);
    expect(moduleEquivalentOf("/showroom/home", type)).toBe(`/${type}`);
    expect(moduleEquivalentOf("/showroom", type)).toBe(`/${type}`);
  });

  it.each(owners)("sends a %s home from the screens only a Showroom has", (type) => {
    expect(moduleEquivalentOf("/showroom/marketplace/orders", type)).toBe(`/${type}`);
    expect(moduleEquivalentOf("/showroom/network/engineers", type)).toBe(`/${type}`);
    expect(moduleEquivalentOf("/showroom/anything-else", type)).toBe(`/${type}`);
  });

  it("gives a contractor its own pages but no product or offer screen", () => {
    expect(moduleEquivalentOf("/showroom/rfqs/new?product=1", "contractor")).toBe("/contractor/rfqs/new?product=1");
    expect(moduleEquivalentOf("/showroom/my-products", "contractor")).toBe("/contractor");
    expect(moduleEquivalentOf("/showroom/my-offers/new", "contractor")).toBe("/contractor");
  });

  it("answers /home for a caller with no module", () => {
    expect(moduleEquivalentOf("/showroom/my-products", null)).toBe("/home");
    expect(moduleEquivalentOf("/showroom/my-products", "installer_technician")).toBe("/home");
  });

  it("never leaves the module for a path that only looks like a showroom one", () => {
    expect(moduleEquivalentOf("//evil.example/x", "supplier")).toBe("/supplier");
    expect(moduleEquivalentOf("/showroom/../admin", "supplier")).toBe("/supplier");
    expect(moduleEquivalentOf(null, "supplier")).toBe("/supplier");
  });
});
