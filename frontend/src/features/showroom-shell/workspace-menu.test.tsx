import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { ShowroomWorkspaceMenu } from "./workspace-menu";
import { ar } from "@/lib/i18n/messages/ar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const branchAction = vi.hoisted(() => ({ select: vi.fn(async () => undefined) }));
vi.mock("@/server/actions/context", () => ({ selectBranch: branchAction.select }));

const branches = [{ id: "b-1", name: "Main", place: "New Cairo, Cairo" }, { id: "b-2", name: "Zayed", place: null }];
const name = "Cairo Ceramics Showroom";

describe("the business menu (no workspace switcher)", () => {
  it("is a plain name when there is nothing to choose", () => {
    renderWithI18n(<ShowroomWorkspaceMenu name={name} branches={[branches[0]!]} activeBranchId="b-1" orgWide />, "en");
    expect(screen.getByTestId("business-name").textContent).toBe(name);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lists the branches with their place and switches the data scope, and nothing else", () => {
    renderWithI18n(<ShowroomWorkspaceMenu name={name} branches={branches} activeBranchId={null} orgWide />, "en");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
    expect(screen.getByText("New Cairo, Cairo")).toBeTruthy();
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    fireEvent.click(screen.getByRole("menuitem", { name: /Zayed/ }));
    expect(branchAction.select).toHaveBeenCalledWith("b-2");
  });

  it("gives a member the way back to their own account", () => {
    renderWithI18n(<ShowroomWorkspaceMenu name={name} accountHref="/home" />, "ar");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
    expect(screen.getByRole("menuitem", { name: ar.workspace.backToAccount }).getAttribute("href")).toBe("/home");
  });
});
