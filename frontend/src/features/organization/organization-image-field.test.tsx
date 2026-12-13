import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";

const actions = vi.hoisted(() => ({
  removeCover: vi.fn(async () => ({ ok: true })),
  removeLogo: vi.fn(async () => ({ ok: true })),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("react-easy-crop", () => ({ default: () => null }));
vi.mock("@/server/actions/organization-image", () => ({
  requestOrganizationImageUploadAction: vi.fn(),
  confirmOrganizationImageUploadAction: vi.fn(),
  removeOrganizationImageAction: actions.removeLogo,
  requestOrganizationCoverUploadAction: vi.fn(),
  confirmOrganizationCoverUploadAction: vi.fn(),
  removeOrganizationCoverAction: actions.removeCover,
}));

import { OrganizationImageField } from "./organization-image-field";

describe("OrganizationImageField", () => {
  beforeEach(() => {
    actions.removeCover.mockClear();
    actions.removeLogo.mockClear();
  });

  it("speaks of the logo by default and of the cover picture for kind cover", () => {
    const { unmount } = renderWithI18n(<OrganizationImageField orgId="o1" imageUrl={null} canManage />, "en");
    expect(screen.getByText("Showroom image")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add image" })).toBeInTheDocument();
    unmount();
    renderWithI18n(<OrganizationImageField kind="cover" orgId="o1" imageUrl={null} canManage />, "en");
    expect(screen.getByText("Showroom cover picture")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add cover" })).toBeInTheDocument();
    expect(screen.getByTestId("organization-cover-field")).toBeInTheDocument();
  });

  it("removes the cover through the cover action, never the logo's", async () => {
    renderWithI18n(<OrganizationImageField kind="cover" orgId="o1" imageUrl="/cover.jpg" canManage />, "en");
    fireEvent.click(screen.getByTestId("organization-cover-remove"));
    fireEvent.click(screen.getByTestId("organization-cover-remove-confirm"));
    await waitFor(() => expect(actions.removeCover).toHaveBeenCalledWith("o1"));
    expect(actions.removeLogo).not.toHaveBeenCalled();
  });

  it("gives a member who cannot manage the picture and no controls", () => {
    renderWithI18n(<OrganizationImageField kind="cover" orgId="o1" imageUrl="/cover.jpg" canManage={false} />, "en");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
