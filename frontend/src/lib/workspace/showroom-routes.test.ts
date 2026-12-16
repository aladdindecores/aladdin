import { describe, expect, it } from "vitest";
import { allModulePaths, ownModuleOf } from "./showroom-routes";

describe("ownModuleOf", () => {
  it("gives each business type its own module and a Showroom none", () => {
    expect(ownModuleOf("supplier")).toBe("/supplier");
    expect(ownModuleOf("design_office")).toBe("/engineer");
    expect(ownModuleOf("contractor_company")).toBe("/contractor");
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
