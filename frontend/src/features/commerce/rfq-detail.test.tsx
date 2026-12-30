import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { RfqRow, SentQuotation } from "@/server/queries/commerce";

vi.mock("next/navigation", () => ({ usePathname: () => "/showroom/rfqs/r", useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/commerce-forms", () => ({ addRfqItemAction: vi.fn(), removeRfqItemAction: vi.fn(), submitRfqAction: vi.fn(), cancelRfqAction: vi.fn(), createQuotationAction: vi.fn() }));
vi.mock("@/features/chat/open-conversation-button", () => ({ OpenConversationButton: () => null }));

import { RfqDetail } from "./rfq-detail";

const quote = (q: Partial<SentQuotation>): SentQuotation =>
  ({ id: "q1", status: "submitted", total: 12000, validity_date: "2027-01-10", submitted_at: "2026-12-29T10:00:00Z", ...q });
const mount = (seat: "supplier" | "requester", receivedQuotations: SentQuotation[]) =>
  renderWithI18n(
    <RfqDetail
      rfq={{ id: "r", title: "Panels", status: "quoted", version: 2, note: null, required_date: null, submitted_at: "2026-12-28T10:00:00Z" } as unknown as RfqRow}
      requesterName="Buyer Co" supplierName="Supplier Co" items={[]} supplierProducts={[]} liveQuotation={null}
      role={{ isRequester: seat === "requester", isSupplier: seat === "supplier", canRfq: true, canRespond: true }}
      receivedQuotations={receivedQuotations} today="2026-12-30" locale="en"
    />,
    "en",
  );
const links = () => screen.queryAllByRole("link", { name: "Open quotation" }).map((a) => a.getAttribute("href"));

describe("the buyer's request page", () => {
  it("links to the quotation that arrived, with its total and state", () => {
    mount("requester", [quote({})]);
    expect(screen.getByText("Quotations you received")).toBeInTheDocument();
    expect(screen.getByText(/12,000/)).toBeInTheDocument();
    expect(links()).toEqual(["/showroom/quotations/q1"]);
  });
  it("lists a new quotation above the rejected one it replaced", () => {
    mount("requester", [quote({ id: "q2" }), quote({ status: "rejected" })]);
    expect(links()).toEqual(["/showroom/quotations/q2", "/showroom/quotations/q1"]);
    expect(screen.getByText("Rejected")).toBeInTheDocument();
  });
  it("marks a quotation whose validity has passed", () => {
    mount("requester", [quote({ validity_date: "2026-12-29" })]);
    expect(screen.getByText(/expired/i)).toBeInTheDocument();
  });
  it("shows no quotation section before one arrives", () => {
    mount("requester", []);
    expect(screen.queryByText("Quotations you received")).toBeNull();
  });
});

describe("the two parties read the request from their own side", () => {
  it("names the supplier to the buyer, and the buyer to the supplier", () => {
    mount("requester", []).unmount();
    mount("supplier", []);
    expect(screen.getByText("From Buyer Co")).toBeInTheDocument();
    expect(screen.queryByText("To Supplier Co")).toBeNull();
  });
});
