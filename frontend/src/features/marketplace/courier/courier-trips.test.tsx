import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";

const step = vi.fn();
const cash = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-couriers", () => ({ courierStepAction: (...a: unknown[]) => step(...a), courierCashHandedAction: () => cash() }));

import { mapHref, tripTask, type CourierBoard, type CourierTrip } from "./courier-model";
import { CourierTrips } from "./courier-trips";
import { courierTrip } from "./courier-fixtures";

const view = (trips: CourierTrip[], over: Partial<CourierBoard> = {}, locale: "ar" | "en" = "en") =>
  renderWithI18n(<CourierTrips board={{ today: "2026-12-30", cash_egp: 0, handed: null, trips, ...over }} />, locale);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  step.mockResolvedValue({ ok: true });
  cash.mockResolvedValue({ ok: true });
});

describe("CourierTrips", () => {
  it("starts at the showroom, and records the pickup", async () => {
    view([courierTrip()]);
    expect(screen.getByRole("heading", { name: "Collect from the showroom" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Call Al Nour Furniture" })).toHaveAttribute("href", "tel:+20212345678");
    expect(screen.queryByLabelText("The buyer's code")).toBeNull();
    press("I have the order");
    await waitFor(() => expect(step).toHaveBeenCalledWith("t1", "picked_up", undefined));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("says what to collect, and delivers only with four digits", async () => {
    view([courierTrip({ state: "picked_up", collect_egp: 7060 })]);
    expect(screen.getByText(/Collect .*7,060.* in cash/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delivered" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("The buyer's code"), { target: { value: "٤٨٢٧" } });
    press("Delivered");
    await waitFor(() => expect(step).toHaveBeenCalledWith("t1", "delivered", "4827"));
  });

  it("tells the courier to take nothing when the order is paid, and shows a wrong code", async () => {
    step.mockResolvedValue({ ok: false, code: "code_wrong" });
    view([courierTrip({ state: "picked_up" })], {}, "ar");
    expect(screen.getByText("لا تأخذ أي مبلغ من الزبون.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("الرمز الذي مع الزبون"), { target: { value: "1111" } });
    press("تم التسليم");
    expect(await screen.findByRole("alert")).toHaveTextContent("الرمز غير صحيح");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks what happened: a new date the first time, the end the second", async () => {
    const { unmount } = view([courierTrip({ state: "picked_up" })]);
    press("Not delivered");
    press("No answer, try again tomorrow");
    await waitFor(() => expect(step).toHaveBeenCalledWith("t1", "no_answer", undefined));
    unmount();
    view([courierTrip({ state: "picked_up", attempts: 1, next_attempt_on: "2026-12-30" })]);
    press("Not delivered");
    expect(screen.getByText("This is the second and last visit.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "The buyer did not take it" })).toBeInTheDocument();
  });

  it("offers no second 'no answer' before the promised day", () => {
    view([courierTrip({ state: "picked_up", attempts: 1, next_attempt_on: "2026-12-31" })]);
    press("Not delivered");
    expect(screen.queryByRole("button", { name: "The buyer did not take it" })).toBeNull();
    expect(screen.getByRole("button", { name: "The buyer refused it" })).toBeInTheDocument();
  });

  it("brings a refused order back", async () => {
    view([courierTrip({ state: "bringing_back" })]);
    press("The showroom has the order");
    await waitFor(() => expect(step).toHaveBeenCalledWith("t1", "brought_back", undefined));
  });

  it("hands the cash over once, then waits for the team", async () => {
    const { unmount } = view([], { cash_egp: 7060 });
    press(/I handed over .*7,060/);
    await waitFor(() => expect(cash).toHaveBeenCalled());
    unmount();
    view([], { cash_egp: 7060, handed: { amount_egp: 7060, at: "2026-12-30T10:00:00Z" } });
    expect(screen.queryByRole("button", { name: /I handed over/ })).toBeNull();
    expect(screen.getByText("Waiting for the team to confirm")).toBeInTheDocument();
  });

  it("knows the next task of a return, and prefers the buyer's pin", () => {
    expect([tripTask({ kind: "return", state: "assigned" }), tripTask({ kind: "return", state: "picked_up" })]).toEqual(["collectReturn", "returnBack"]);
    expect(mapHref("Maadi", 30, 31.2)).toContain("query=30%2C31.2");
    expect(mapHref("Maadi")).toContain("query=Maadi");
  });
});
