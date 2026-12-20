import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ entries: [] as { kind: string }[], active: null as { orgType: string } | null }));
vi.mock("server-only", () => ({}));
// the global setup answers `/b2b` for every test; this one is about the real module of each account type
vi.unmock("@/lib/workspace/module-base");
vi.mock("@/server/queries/request-workspace", () => ({ loadRequestWorkspaceContext: async () => ({ entries: state.entries, active: state.active }) }));

import { accountBase } from "./account-base";
import { accountBaseFor } from "./model";

describe("accountBaseFor", () => {
  it("is the one rule: a person stays on /home, otherwise the business module", () => {
    expect(accountBaseFor([{ kind: "personal" }] as never, "/supplier")).toBe("/home");
    expect(accountBaseFor([{ kind: "business" }] as never, "/supplier")).toBe("/supplier");
  });
});

describe("accountBase", () => {
  it("is /home for a person, even one who works in a showroom", async () => {
    state.entries = [{ kind: "personal" }, { kind: "business" }];
    state.active = { orgType: "showroom_dealer" };
    await expect(accountBase()).resolves.toBe("/home");
  });
  it("is the module of a business-only account", async () => {
    state.entries = [{ kind: "business" }];
    state.active = { orgType: "supplier" };
    await expect(accountBase()).resolves.toBe("/supplier");
  });
});
