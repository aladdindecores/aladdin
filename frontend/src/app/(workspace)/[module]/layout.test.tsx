import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/features/workspace/module-layout", () => ({ ModuleLayout: () => null }));
const guard = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/features/showroom-shell/context", () => ({ requireShowroomContext: guard }));

import ModuleRootLayout from "./layout";
import { ModuleLayout } from "@/features/workspace/module-layout";

const open = (module: string, children: ReactNode = null) => ModuleRootLayout({ children, params: Promise.resolve({ module }) });

describe("[module] layout (ADR-0045)", () => {
  it.each([
    ["supplier", "supplier"],
    ["manufacturer", "manufacturer"],
    ["importer", "importer"],
    ["engineer", "engineer"],
    ["contractor", "contractor"],
  ])("serves /%s for the %s organization type", async (module, orgType) => {
    const element = await open(module);
    expect(element.type).toBe(ModuleLayout);
    expect(element.props.orgType).toBe(orgType);
  });

  it("guards /showroom for the Showroom and draws no shell of its own", async () => {
    const element = await open("showroom", "page");
    expect(guard).toHaveBeenCalled();
    expect(element.type).not.toBe(ModuleLayout);
    expect(element.props.children).toBe("page");
  });

  // The segment is the first one of the address, so every unknown address reaches this layout.
  it.each(["zz-missing", "favicon.ico", "Supplier", "constructor", "__proto__"])("answers 404 for /%s", async (module) => {
    await expect(open(module)).rejects.toThrow("NOT_FOUND");
  });
});
