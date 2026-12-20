import { describe, expect, it, vi } from "vitest";

const rpc = vi.fn(async () => ({ error: null }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc }) }));

import { requestIdentityChangeAction } from "./organization-governance";

describe("requestIdentityChangeAction", () => {
  it("sends the two names and no base name", async () => {
    const form = new FormData();
    form.set("orgId", "9c000000-cccc-4ccc-8ccc-0000000004c1");
    form.set("nameAr", "معرض النيل");
    form.set("nameEn", "Nile Showroom");
    expect((await requestIdentityChangeAction({ ok: false }, form)).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("organization_identity_change_request", {
      p_org_id: "9c000000-cccc-4ccc-8ccc-0000000004c1",
      p_name_ar: "معرض النيل",
      p_name_en: "Nile Showroom",
    });
  });
});
