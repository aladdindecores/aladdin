import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  registration: "access_ready",
  data: null as unknown,
  mandatory: { required: false, orgType: null } as { required: boolean; orgType: string | null },
  flow: vi.fn(),
  basics: null as unknown,
  basicsError: false,
  user: { id: "u1", email: "owner@b.test" } as { id: string; email: string },
  profile: null as null | Record<string, unknown>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/server/queries/registration", () => ({
  getRegistrationState: async () => state.registration,
  hasAppAccess: (s: string) => s === "access_ready" || s === "active_personal",
}));
vi.mock("@/server/queries/onboarding", () => ({ getBusinessOnboardingData: async () => state.data }));
vi.mock("@/server/queries/business-setup", () => ({ loadMandatoryBusinessSetup: async () => state.mandatory }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.profile }) }) }) }),
  }),
}));
vi.mock("@/server/queries/account-basics", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/queries/account-basics")>();
  return {
    missingBasics: real.missingBasics,
    loadAccountBasics: async () => {
      if (state.basicsError) throw new Error("read failed");
      return state.basics;
    },
  };
});
vi.mock("@/server/queries/specialty-source", () => ({
  loadSpecialtySource: async (kind: string) =>
    kind === "trades" ? { kind: "trades", keys: ["painting"] } : null,
}));
vi.mock("@/features/onboarding/business-flow", () => ({
  BusinessFlow: (props: unknown) => {
    state.flow(props);
    return null;
  },
}));

import BusinessOnboardingPage from "./page";

const business = (orgType: string | null, displayName: string | null = null) => ({
  legalName: null,
  displayName,
  orgType,
  description: null,
  governorate: null,
  city: null,
  primaryBranchName: null,
  organizationId: null,
  completedAt: null,
});

const data = (over: Record<string, unknown> = {}) => ({
  selectedTrack: "business",
  selectedAccountType: "showroom_dealer",
  draftId: null,
  business: business(null),
  ...over,
});

type FlowProps = {
  answers: { orgType: string | null; displayName: string | null };
  presetOrgType: string | null;
  draftId: string | null;
  basics: { specialties: boolean; source: { kind: string } | null } | null;
  accountEmail: string | null;
};
/** The page returns the wizard element; its props are what the wizard will be given. */
async function flowProps(): Promise<FlowProps> {
  const element = (await BusinessOnboardingPage()) as unknown as { props: FlowProps };
  state.flow(element.props);
  return element.props;
}

beforeEach(() => {
  state.flow.mockClear();
  state.registration = "access_ready";
  state.data = data();
  state.mandatory = { required: false, orgType: null };
  state.basics = null;
  state.basicsError = false;
  state.user = { id: "u1", email: "owner@b.test" };
  state.profile = null;
});

const accountBasics = (over: Record<string, unknown> = {}) => ({
  phone: null,
  governorate: null,
  city: null,
  cityCustom: null,
  specialtyKind: "none",
  specialties: [],
  ...over,
});

describe("/onboarding/business", () => {
  it("carries the registered type into the wizard, so the type is never asked twice", async () => {
    state.mandatory = { required: true, orgType: "showroom_dealer" };
    const props = await flowProps();
    expect(props.presetOrgType).toBe("showroom_dealer");
    expect(props.answers.orgType).toBe("showroom_dealer");
  });

  it.each(["supplier", "manufacturer", "importer"])("a %s registration is created as that type", async (orgType) => {
    state.data = data({ selectedAccountType: orgType });
    state.mandatory = { required: true, orgType };
    const props = await flowProps();
    expect(props.presetOrgType).toBe(orgType);
    expect(props.answers.orgType).toBe(orgType);
  });

  it("while the first business is outstanding, the REGISTERED type wins over a different type left in an old draft", async () => {
    state.data = data({ business: business("supplier"), draftId: "draft-9" });
    state.mandatory = { required: true, orgType: "importer" };
    const props = await flowProps();
    expect(props.answers.orgType).toBe("importer");
    expect(props.presetOrgType).toBe("importer");
  });

  it("resumes the open draft after an interruption (same draft id, same saved answers)", async () => {
    state.data = data({ draftId: "draft-9", business: business("showroom_dealer", "Nile Showroom") });
    state.mandatory = { required: true, orgType: "showroom_dealer" };
    const props = await flowProps();
    expect(props.draftId).toBe("draft-9");
    expect(props.answers.displayName).toBe("Nile Showroom");
  });

  it("an owner adding another business keeps the old behaviour (the registration type decides, no lock)", async () => {
    state.data = data({ selectedAccountType: "supplier" });
    state.mandatory = { required: false, orgType: null };
    const props = await flowProps();
    expect(props.presetOrgType).toBe("supplier");
  });

  it("keeps its existing guards: signed out -> sign in; not yet access_ready -> /onboarding; no business intent -> /onboarding", async () => {
    state.registration = "unverified";
    await expect(BusinessOnboardingPage()).rejects.toThrow("REDIRECT:/auth/sign-in");
    state.registration = "account_type_pending";
    await expect(BusinessOnboardingPage()).rejects.toThrow("REDIRECT:/onboarding");
    state.registration = "access_ready";
    state.data = data({ selectedTrack: "professional" });
    await expect(BusinessOnboardingPage()).rejects.toThrow("REDIRECT:/onboarding");
    expect(state.flow).not.toHaveBeenCalled();
  });

  it("asks only missing specialties inside the wizard: the number belongs to the business", async () => {
    state.mandatory = { required: true, orgType: "showroom_dealer" };
    state.basics = accountBasics({ specialtyKind: "trades" });
    expect((await flowProps()).basics).toEqual({ specialties: true, source: { kind: "trades", keys: ["painting"] } });
  });

  it("never asks what the account already has, and never asks an owner adding another business", async () => {
    state.mandatory = { required: true, orgType: "showroom_dealer" };
    state.basics = accountBasics();
    expect((await flowProps()).basics).toBeNull();

    state.mandatory = { required: false, orgType: null };
    state.basics = accountBasics({ specialtyKind: "trades" });
    expect((await flowProps()).basics).toBeNull();
  });

  it("shows what sign-up already gave: the name, the verified number and the account e-mail", async () => {
    state.mandatory = { required: true, orgType: "supplier" };
    state.profile = { display_name: "AH Supply", phone_e164: "+201012345678", phone_verified_at: "2026-01-01T00:00:00Z" };
    const props = await flowProps();
    expect(props.answers).toMatchObject({ displayName: "AH Supply", contactPhone: "+201012345678", contactEmail: "owner@b.test" });
    expect(props.accountEmail).toBe("owner@b.test");
  });

  it("neither an unverified number nor the phone-login alias is carried over", async () => {
    state.mandatory = { required: true, orgType: "supplier" };
    state.user = { id: "u1", email: "201012345678@craftsman-login.aladdin.invalid" };
    state.profile = { display_name: "AH Supply", phone_e164: "+201012345678", phone_verified_at: null };
    const props = await flowProps();
    expect(props.answers).toMatchObject({ contactPhone: null, contactEmail: null });
    expect(props.accountEmail).toBeNull();
  });

  it("a failed basics read never blocks business setup", async () => {
    state.mandatory = { required: true, orgType: "showroom_dealer" };
    state.basicsError = true;
    expect((await flowProps()).basics).toBeNull();
  });
});
