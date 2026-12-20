import { describe, expect, it } from "vitest";
import type { BusinessAnswers } from "@/server/queries/onboarding";
import { prefillBusinessAnswers } from "./business-prefill";

const empty = { displayName: null, contactPhone: null, contactEmail: null } as BusinessAnswers;
const account = { displayName: "AH Showroom", verifiedPhone: "+201012345678", email: "a@b.test" };

describe("prefillBusinessAnswers", () => {
  it("shows what sign-up already gave", () => {
    expect(prefillBusinessAnswers(empty, account)).toMatchObject({ displayName: "AH Showroom", contactPhone: "+201012345678", contactEmail: "a@b.test" });
  });

  it("never replaces what the person typed in a resumed draft", () => {
    const draft = { ...empty, displayName: "Typed", contactPhone: "+201112223334", contactEmail: "typed@b.test" };
    expect(prefillBusinessAnswers(draft, account)).toMatchObject({ displayName: "Typed", contactPhone: "+201112223334", contactEmail: "typed@b.test" });
  });

  it("invents no e-mail for a phone registration and skips a number that is not a mobile", () => {
    const result = prefillBusinessAnswers(empty, { displayName: null, verifiedPhone: "+20225555555", email: null });
    expect(result).toMatchObject({ displayName: null, contactPhone: null, contactEmail: null });
  });
});
