import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { OrderRow, ProjectRow } from "@/server/queries/execution";

const mocks = vi.hoisted(() => ({ start: vi.fn(), deliver: vi.fn(), receive: vi.fn(), issue: vi.fn(), cancel: vi.fn(), project: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/showroom/orders/o", useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/execution-forms", () => ({
  startOrderAction: mocks.start, markOrderDeliveredAction: mocks.deliver, confirmOrderReceiptAction: mocks.receive,
  reportOrderIssueAction: mocks.issue, cancelOrderAction: mocks.cancel, createProjectAction: mocks.project,
}));
vi.mock("@/features/chat/open-conversation-button", () => ({ OpenConversationButton: () => null }));

import { OrderDetail } from "./order-detail";

const order = {
  id: "o1", quotation_id: "q1", title: "Villa", status: "in_progress", version: 4, total: 100, subtotal: 100, discount_amount: 0, transport_amount: 0,
  tax_amount: 0, confirmed_at: "2026-12-29T10:00:00Z", started_at: "2026-12-29T11:00:00Z", delivered_at: null, completed_at: null, cancelled_at: null,
  issue_note: null, issue_reported_at: null, note: null,
} as unknown as OrderRow;
const delivered = { status: "delivered", delivered_at: "2026-12-30T10:00:00Z" } as const;
const supplier = { isSupplier: true, isRequester: false, canManage: true, canOrder: false, canProject: true };
const buyer = { isSupplier: false, isRequester: true, canManage: false, canOrder: true, canProject: false };
const mount = (patch: Partial<OrderRow>, role: typeof supplier, project: Partial<ProjectRow> | null = null, locale: "en" | "ar" = "en") =>
  renderWithI18n(
    <OrderDetail order={{ ...order, ...patch }} items={[]} project={project as ProjectRow | null} supplierName="Nile" requesterName="Delta" role={role} locale={locale} />,
    locale,
  );
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ ok: true })));

describe("the supplier delivers", () => {
  it("marks a started order delivered, at the version on the screen", async () => {
    mount({}, supplier);
    fireEvent.click(button("Mark as delivered")!);
    await waitFor(() => expect(mocks.deliver).toHaveBeenCalledTimes(1));
    const fd = mocks.deliver.mock.calls[0]![1] as FormData;
    expect([fd.get("orderId"), fd.get("expectedVersion")]).toEqual(["o1", "4"]);
  });

  it("is not offered before the start, after the delivery, or to the buyer", () => {
    for (const [patch, role] of [[{ status: "confirmed" }, supplier], [delivered, supplier], [{}, buyer]] as const) {
      const { unmount } = mount(patch, role);
      expect(button("Mark as delivered")).toBeNull();
      unmount();
    }
  });

  it("leaves an open project to deliver the order, and offers the button again once it is complete", () => {
    const { unmount } = mount({}, supplier, { id: "p", status: "active" });
    expect(button("Mark as delivered")).toBeNull();
    unmount();
    mount({}, supplier, { id: "p", status: "completed" });
    expect(button("Mark as delivered")).not.toBeNull();
  });
});

describe("the buyer answers", () => {
  it("confirms receipt only after a second click in the dialog", async () => {
    mount(delivered, buyer);
    fireEvent.click(button("Confirm receipt")!);
    expect(mocks.receive).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm receipt" }));
    await waitFor(() => expect(mocks.receive).toHaveBeenCalledTimes(1));
    expect((mocks.receive.mock.calls[0]![1] as FormData).get("expectedVersion")).toBe("4");
  });

  it("reports a problem with its reason, and shows what is wrong with the reason", async () => {
    mocks.issue.mockResolvedValue({ ok: false, fieldErrors: { note: "execution.validation.issueNote" } });
    mount(delivered, buyer);
    fireEvent.click(button("Report a problem")!);
    fireEvent.change(screen.getByLabelText("What is the problem?"), { target: { value: "x" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Report a problem" }));
    expect(await screen.findByText("Describe the problem in 3 to 1000 characters.")).toBeTruthy();
    expect((mocks.issue.mock.calls[0]![1] as FormData).get("note")).toBe("x");
  });

  it("is not asked before the delivery, nor without the permission to order", () => {
    const { unmount } = mount({}, buyer);
    expect(button("Confirm receipt")).toBeNull();
    unmount();
    mount(delivered, { ...buyer, canOrder: false });
    expect(button("Confirm receipt")).toBeNull();
    expect(screen.getByText(/completes when the buyer confirms/)).toBeTruthy();
  });
});

it("tells the supplier it waits for the buyer, without the buyer's buttons", () => {
  mount(delivered, supplier, null, "ar");
  expect(screen.getByText("في انتظار تأكيد الاستلام")).toBeTruthy();
  expect(button("تأكيد الاستلام")).toBeNull();
});

it("shows both sides the last problem", () => {
  for (const role of [supplier, buyer]) {
    const { unmount } = mount({ issue_note: "Two boxes broken", issue_reported_at: "2026-12-30T10:00:00Z" }, role);
    expect(screen.getByText("Two boxes broken")).toBeTruthy();
    unmount();
  }
});

it("does not show an empty delivery step on an order completed before this existed", () => {
  mount({ status: "completed", completed_at: "2026-12-29T12:00:00Z" }, buyer);
  expect(screen.queryByText("Order delivered")).toBeNull();
});
