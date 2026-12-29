import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithI18n } from "@/test/render";
import { legalDocument } from "./content";
import { centralRefund, centralTerms } from "./central-payment";
import { LegalDocumentView } from "./legal-document";

const rules = { changeMind: "both", since: "2027-01-10" } as const;

describe("legal pages once buyers pay Aladdin", () => {
  it.each(["en", "ar"] as const)("the %s Terms stop saying Aladdin does not process payments between users", (locale) => {
    const before = JSON.stringify(legalDocument("terms", locale));
    const after = JSON.stringify(centralTerms(legalDocument("terms", locale), locale));
    const old = locale === "en" ? "Aladdin does not process payments between users." : "لا يتولى علاء الدين تحصيل المدفوعات بين المستخدمين.";
    expect(before).toContain(old);
    expect(after).not.toContain(old);
    expect(after).toContain(locale === "en" ? "For Marketplace orders you pay Aladdin." : "في طلبات السوق، تدفع لعلاء الدين.");
  });

  it("prints the deduction the admin chose", () => {
    const row = (changeMind: "both" | "return_only" | "none") => JSON.stringify(centralRefund(legalDocument("refund", "ar"), "ar", { changeMind, since: "2027-01-10" }));
    expect(row("both")).toContain("ناقص رسوم التوصيل وشحن الإرجاع");
    expect(row("return_only")).toContain("تسترد ما دفعته، ناقص شحن الإرجاع");
    expect(row("none")).toContain("تسترد كل ما دفعته");
  });

  it("says the same thing in both languages", () => {
    const shape = (locale: "en" | "ar") => [centralRefund(legalDocument("refund", locale), locale, rules), centralTerms(legalDocument("terms", locale), locale)]
      .map((d) => d.sections.map((s) => [s.id, s.blocks.map((b) => [b.kind, "items" in b ? b.items.length : "rows" in b ? b.rows.length : 1])]));
    expect(shape("en")).toEqual(shape("ar"));
  });

  it("shows the day it took effect, and nothing changes while buyers pay the showroom", () => {
    const { unmount } = renderWithI18n(<LegalDocumentView documentKey="refund" central={rules} />, "en");
    expect(document.querySelector('time[datetime="2027-01-10"]')).toBeInTheDocument();
    expect(screen.getByText("Delivered later than promised")).toBeInTheDocument();
    unmount();
    renderWithI18n(<LegalDocumentView documentKey="refund" central={null} />, "en");
    expect(document.querySelector('time[datetime="2026-12-24"]')).toBeInTheDocument();
    expect(screen.queryByText("Delivered later than promised")).not.toBeInTheDocument();
  });
});
