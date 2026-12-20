import { afterEach, describe, expect, it, vi } from "vitest";
import { accountSection } from "./account-section";

afterEach(() => vi.unstubAllEnvs());

describe("accountSection", () => {
  it("lists the profile and the addresses", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_PREVIEW", "true");
    expect(accountSection(true).items.map((i) => i.href)).toEqual(["/home/profile", "/home/addresses"]);
  });

  it("points at the account type's own pages", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_PREVIEW", "true");
    expect(accountSection(true, "/supplier").items.map((i) => i.href)).toEqual(["/supplier/profile", "/supplier/addresses"]);
  });

  it("leaves the addresses out while the Marketplace is closed", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_PREVIEW", "false");
    expect(accountSection(false).items.map((i) => i.href)).toEqual(["/home/profile"]);
  });
});
