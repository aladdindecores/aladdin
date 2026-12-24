import { describe, expect, it } from "vitest";
import { activeSection } from "./active-section";
import { deliveredLabel, returnVerdict } from "./return-rules";

describe("return windows", () => {
  it("counts the last day of a window as open", () => {
    expect(returnVerdict("changeOfMind", 14, "ar")).toEqual({ open: true, label: "متاح، واليوم آخر يوم" });
    expect(returnVerdict("changeOfMind", 15, "ar")).toEqual({ open: false, label: "انتهت المدة" });
    expect(returnVerdict("defect", 30, "en").open).toBe(true);
    expect(returnVerdict("damage", 3, "en").open).toBe(false);
  });
  it("uses the right Arabic plural", () => {
    const left = (days: number) => returnVerdict("defect", 30 - days, "ar").label;
    expect([1, 2, 3, 10, 11].map(left)).toEqual(["متاح، باقٍ يوم واحد", "متاح، باقٍ يومان", "متاح، باقٍ ٣ أيام", "متاح، باقٍ ١٠ أيام", "متاح، باقٍ ١١ يومًا"]);
    expect([0, 1, 2, 5].map((d) => deliveredLabel(d, "ar"))).toEqual(["استلمته اليوم", "استلمته أمس", "استلمته منذ يومين", "استلمته منذ ٥ أيام"]);
  });
});

describe("activeSection", () => {
  const edges = [{ top: -300, bottom: 100 }, { top: 100, bottom: 500 }, { top: 500, bottom: 600 }];
  it("is the last section above the reading line, with the progress through it", () => {
    expect(activeSection(edges, 200, false)).toEqual({ index: 1, progress: 0.25, started: true });
  });
  it("has not started above the first section", () => {
    expect(activeSection([{ top: 400, bottom: 800 }], 200, false)).toEqual({ index: 0, progress: 0, started: false });
  });
  it("is the last section at the end of the page, even a short one", () => {
    expect(activeSection(edges, 200, true)).toEqual({ index: 2, progress: 1, started: true });
  });
});
