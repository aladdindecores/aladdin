import { describe, expect, it } from "vitest";
import { DEFAULT_MARKETPLACE_HOME, isActive, remaining } from "./marketplace-sections";

describe("marketplace home schedule", () => {
  const now = new Date("2030-01-10T12:00:00Z");
  it("is active only inside its window", () => {
    expect(isActive({ startsAt: "2030-01-10T00:00:00Z", endsAt: "2030-01-11T00:00:00Z" }, now)).toBe(true);
    expect(isActive({ startsAt: "2030-01-11T00:00:00Z" }, now)).toBe(false);
    expect(isActive({ endsAt: "2030-01-10T11:59:59Z" }, now)).toBe(false);
    expect(isActive({}, now)).toBe(true);
  });
  it("never activates on an invalid date", () => {
    expect(isActive({ endsAt: "not-a-date" }, now)).toBe(false);
  });
  it("counts down to the scheduled end and stops at zero", () => {
    expect(remaining("2030-01-11T13:02:03Z", now)).toEqual({ done: false, days: 1, hours: 1, minutes: 2, seconds: 3 });
    expect(remaining("2030-01-09T00:00:00Z", now).done).toBe(true);
  });
  it("ships the layout without inventing an offer, a discount or a date", () => {
    const c = DEFAULT_MARKETPLACE_HOME;
    expect([c.dealsBar, c.flash, c.newsletter]).toEqual([null, null, null]);
    expect(c.percentBanner?.percent).toBe(0);
    expect(c.campaignHero?.offers).toBeUndefined();
    for (const surface of [c.campaignHero, c.percentBanner, c.collectionBanner]) expect([surface?.startsAt, surface?.endsAt]).toEqual([undefined, undefined]);
  });

});
