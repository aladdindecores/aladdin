import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ message: "" }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ error: { message: state.message } }),
  }),
}));

import { acceptInvitation } from "./invitations";

const accept = () => {
  const form = new FormData();
  form.set("token", "t".repeat(32));
  return acceptInvitation({ ok: false }, form);
};

beforeEach(() => {
  state.message = "";
});

describe("acceptInvitation", () => {
  it("says why when the account already belongs to a business", async () => {
    state.message = "one_business_per_account";
    expect(await accept()).toEqual({ ok: false, code: "invite.error.hasBusiness" });
  });

  it("stays generic for an unknown refusal", async () => {
    state.message = "something else";
    expect(await accept()).toEqual({ ok: false, code: "invite.error.generic" });
  });
});
