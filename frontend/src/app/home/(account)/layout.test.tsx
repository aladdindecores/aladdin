import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const state = vi.hoisted(() => ({ base: "/home" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/workspace/account-base", () => ({ accountBase: async () => state.base }));
vi.mock("@/server/queries/personal-home", () => ({ loadPersonalHome: async () => ({ variant: "consumer", displayName: "Nile" }) }));
vi.mock("@/server/queries/profile-identity", () => ({ loadMyIdentity: async () => null, loadMyProfileCompletion: async () => null }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => null }));
vi.mock("@/features/profile/account-menu", () => ({ AccountMenu: () => <nav data-testid="menu" /> }));

import AccountLayout from "./layout";

const show = async () => render(<>{await AccountLayout({ children: <p>page</p> })}</>);

describe("account frame", () => {
  it("draws the personal account menu for a person", async () => {
    state.base = "/home";
    expect((await show()).queryByTestId("menu")).not.toBeNull();
  });
  it("draws no personal menu around a business account's checkout addresses", async () => {
    state.base = "/showroom";
    const view = await show();
    expect(view.queryByTestId("menu")).toBeNull();
    expect(view.getByText("page")).toBeTruthy();
  });
});
