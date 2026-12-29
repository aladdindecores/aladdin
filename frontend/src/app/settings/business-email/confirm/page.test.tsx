import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
const identity = vi.fn();
vi.mock("@/server/auth/session", () => ({ getSessionIdentity: () => identity() }));
const base = vi.fn();
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: () => base() }));

import Page from "./page";

const open = (token?: string) => Page({ searchParams: Promise.resolve({ token }) });

describe("the link in the business e-mail message", () => {
  it("opens inside the module of the business", async () => {
    identity.mockResolvedValue({ id: "u1" });
    base.mockResolvedValue("/showroom");
    await expect(open("a-b_1")).rejects.toThrow("to /showroom/settings/business-email?token=a-b_1");
    base.mockResolvedValue("/supplier");
    await expect(open("a-b_1")).rejects.toThrow("to /supplier/settings/business-email?token=a-b_1");
    base.mockResolvedValue("/home");
    await expect(open("a-b_1")).rejects.toThrow(/^to \/home$/);
  });

  it("asks a signed-out visitor to sign in, then comes back to the same link", async () => {
    identity.mockResolvedValue(null);
    await expect(open("a-b_1")).rejects.toThrow("to /auth/sign-in?next=%2Fsettings%2Fbusiness-email%2Fconfirm%3Ftoken%3Da-b_1");
  });
});
