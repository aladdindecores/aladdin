import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { courierTrip } from "@/features/marketplace/courier/courier-fixtures";
import { renderWithI18n } from "@/test/render";
import type { CourierRow, CouriersBoardData } from "./couriers-model";

const assign = vi.fn();
const save = vi.fn();
const review = vi.fn();
const newCode = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-couriers", () => ({
  assignTripAction: (...a: unknown[]) => assign(...a),
  saveCourierAction: (...a: unknown[]) => save(...a),
  reviewCashAction: (...a: unknown[]) => review(...a),
  newOrderCodeAction: (...a: unknown[]) => newCode(...a),
}));

import { CouriersBoard } from "./couriers-board";
import { firstTab } from "./couriers-model";

const courier = (over: Partial<CourierRow> = {}): CourierRow => ({ user_id: "c1", name: "Karim", phone: "+201012345678", is_active: true, has_role: true, open_trips: 0, cash_egp: 0, handed: null, ...over });
const data = (over: Partial<CouriersBoardData> = {}): CouriersBoardData => ({ waiting: [], out: [], blocked: [], couriers: [courier()], ...over });
const waiting = { ...courierTrip({ collect_egp: 10000 }), since: "2026-12-29T08:00:00Z", state: undefined };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const order = courierTrip().order_id;

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of [assign, save, review, newCode]) fn.mockResolvedValue({ ok: true });
});

describe("CouriersBoard", () => {
  it("sends a ready order to the only courier in one press", async () => {
    const { state: _state, ...trip } = waiting;
    renderWithI18n(<CouriersBoard data={data({ waiting: [trip] })} />, "en");
    expect(screen.getByText(/10,000/)).toBeInTheDocument();
    press("Send to the courier");
    await waitFor(() => expect(assign).toHaveBeenCalledWith(order, null, "c1"));
    expect(await screen.findByText("Order MP-000123: sent to Karim.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("waits for a choice between couriers, and leaves out who is paused or left", () => {
    const { state: _state, ...trip } = waiting;
    renderWithI18n(<CouriersBoard data={data({ waiting: [trip], couriers: [courier(), courier({ user_id: "c2", name: "Samy" }), courier({ user_id: "c3", name: "Paused", is_active: false }), courier({ user_id: "c4", name: "Left", has_role: false })] })} />, "en");
    expect(screen.getByRole("button", { name: "Send to the courier" })).toBeDisabled();
    expect(document.querySelectorAll("select option")).toHaveLength(3);
  });

  it("offers the invitation when nobody can take a trip", () => {
    const { state: _state, ...trip } = waiting;
    renderWithI18n(<CouriersBoard data={data({ waiting: [trip], couriers: [] })} canInvite />, "en");
    expect(screen.getByText("No courier is available right now.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Invite a courier" })).toHaveAttribute("href", "/admin/staff");
    expect(screen.queryByRole("button", { name: "Send to the courier" })).toBeNull();
  });

  it("confirms counted cash, and asks again before saying it did not arrive", async () => {
    const handed = { id: "h1", amount_egp: 7060, at: "2026-12-30T10:00:00Z" };
    renderWithI18n(<CouriersBoard data={data({ couriers: [courier({ cash_egp: 7060, handed })] })} />, "en");
    press("Did not arrive");
    expect(review).not.toHaveBeenCalled();
    press("Cancel");
    review.mockResolvedValueOnce({ ok: false, code: "own_cash" });
    press(/I received .*7,060/);
    expect(await screen.findByRole("alert")).toHaveTextContent("Another admin confirms it");
    press("Did not arrive");
    press("Yes, confirm");
    await waitFor(() => expect(review).toHaveBeenLastCalledWith("h1", false));
  });

  it("moves an open trip to another courier only after asking who", async () => {
    renderWithI18n(<CouriersBoard data={data({ out: [{ ...courierTrip({ state: "picked_up" }), courier_user_id: "c1", since: "2026-12-29T08:00:00Z" }], couriers: [courier(), courier({ user_id: "c2", name: "Samy" })] })} />, "en");
    expect(screen.getByText("On the way to the buyer")).toBeInTheDocument();
    press("Change the courier");
    press("Send to the courier");
    await waitFor(() => expect(assign).toHaveBeenCalledWith(order, null, "c2"));
  });

  it("shows a blocked code on every tab and makes a new one", async () => {
    renderWithI18n(<CouriersBoard data={data({ blocked: [{ order_id: order, order_number: "MP-000123", buyer_name: "Mona", seller_name: "Al Nour", by: "aladdin" }] })} />, "en");
    press(/Couriers/);
    const alert = screen.getByRole("region", { name: /blocked after 5 tries/ });
    fireEvent.click(within(alert).getByRole("button", { name: "Make a new code" }));
    await waitFor(() => expect(newCode).toHaveBeenCalledWith(order));
  });

  it("does not save a courier with a wrong phone", async () => {
    renderWithI18n(<CouriersBoard data={data()} />, "en");
    press(/^Couriers/);
    press("Edit");
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "12" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "01012345678" } });
    fireEvent.click(screen.getByRole("checkbox"));
    press("Save");
    await waitFor(() => expect(save).toHaveBeenCalledWith("c1", "Karim", "01012345678", false));
  });

  it("opens on the work: orders, then cash, then trips", () => {
    const { state: _state, ...trip } = waiting;
    const cash = courier({ cash_egp: 5, handed: { id: "h", amount_egp: 5, at: "" } });
    const out = [{ ...courierTrip(), courier_user_id: "c1", since: "" }];
    expect([firstTab(data({ waiting: [trip], couriers: [cash] })), firstTab(data({ couriers: [cash], out })), firstTab(data({ out })), firstTab(data())]).toEqual(["waiting", "cash", "out", "waiting"]);
  });
});
