import { describe, expect, it } from "vitest";
import type { WorkspaceEntry } from "@/lib/workspace/model";
import {
  BUSINESS_CREATOR_PERSONAS,
  canCreateBusiness,
  decideBusinessCreation,
} from "./entitlements";

const personal: WorkspaceEntry = { kind: "personal", name: "P", persona: null };
const biz = (orgType: string, relationship: "owner" | "manager" | "member"): WorkspaceEntry => ({
  kind: "business",
  organizationId: "o1",
  name: "Org",
  orgType,
  relationship,
});

describe("canCreateBusiness — an entitlement of the account type, never of a membership", () => {
  it("is true for exactly the six approved personas (a Contractor applies for a contractor organization)", () => {
    expect([...BUSINESS_CREATOR_PERSONAS].sort()).toEqual(
      ["contractor", "engineer", "importer", "manufacturer", "showroom_dealer", "supplier"].sort(),
    );
    for (const persona of BUSINESS_CREATOR_PERSONAS) {
      expect(canCreateBusiness({ persona, entries: [personal] }), persona).toBe(true);
    }
  });

  it("is false for installer/craftsman, sales, personal and every other persona", () => {
    for (const persona of [
      "installer_technician",
      "sales",
      "end_consumer",
      null,
    ]) {
      expect(canCreateBusiness({ persona, entries: [personal] }), String(persona)).toBe(false);
    }
  });

  it("is not granted by holding a membership as an employee or manager", () => {
    for (const relationship of ["member", "manager"] as const) {
      expect(canCreateBusiness({ persona: null, entries: [biz("showroom_dealer", relationship)] })).toBe(false);
    }
  });

  it("is false for any account that already has a business: one login, one business", () => {
    for (const persona of [null, ...BUSINESS_CREATOR_PERSONAS]) {
      for (const relationship of ["owner", "manager", "member"] as const) {
        expect(canCreateBusiness({ persona, entries: [personal, biz("supplier", relationship)] }), `${persona} ${relationship}`).toBe(false);
      }
    }
  });

  it("never lets a salesperson or craftsman create, even as owner of an approved-type org", () => {
    expect(canCreateBusiness({ persona: "sales", entries: [biz("showroom_dealer", "owner")] })).toBe(false);
    expect(canCreateBusiness({ persona: "installer_technician", entries: [biz("supplier", "owner")] })).toBe(false);
  });
});

describe("decideBusinessCreation — the /business/new gate", () => {
  const base = { persona: null as string | null, entries: [personal] as WorkspaceEntry[], openDraftId: null, registrationBusinessIntent: false };

  it("denies installer, sales and personal with no draft and no registration intent", () => {
    for (const persona of ["installer_technician", "sales", "end_consumer"]) {
      expect(decideBusinessCreation({ ...base, persona }).allowed, persona).toBe(false);
    }
  });

  it("denies membership alone", () => {
    expect(decideBusinessCreation({ ...base, entries: [personal, biz("showroom_dealer", "member")] }).allowed).toBe(false);
  });

  it("allows a contractor to apply for a contractor organization (persona authority)", () => {
    expect(decideBusinessCreation({ ...base, persona: "contractor" })).toEqual({ allowed: true, via: "entitlement" });
  });

  it("allows an engineer (persona authority)", () => {
    expect(decideBusinessCreation({ ...base, persona: "engineer" })).toEqual({ allowed: true, via: "entitlement" });
  });

  it("denies an account that already has a business, whatever else says yes", () => {
    const owned = { ...base, persona: "engineer", entries: [biz("supplier", "owner")] };
    for (const input of [owned, { ...owned, registrationBusinessIntent: true }, { ...owned, openDraftId: "d1" }]) {
      expect(decideBusinessCreation(input)).toEqual({ allowed: false, via: null });
    }
  });

  it("allows a first business from an approved registration choice, with no organization yet", () => {
    expect(decideBusinessCreation({ ...base, registrationBusinessIntent: true })).toEqual({ allowed: true, via: "registration" });
  });

  it("allows completing an already-open draft, whatever the persona", () => {
    expect(decideBusinessCreation({ ...base, persona: "contractor", openDraftId: "d1" })).toEqual({ allowed: true, via: "draft" });
  });
});
