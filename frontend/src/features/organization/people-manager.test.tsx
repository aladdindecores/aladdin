import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { en } from "@/lib/i18n/messages/en";
import type { OrgInvitation } from "@/server/queries/organization";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const revoke = vi.fn(async (_prev: unknown, _fd: FormData) => ({ ok: true }));
vi.mock("@/server/actions/organization-forms", () => ({
  inviteMemberAction: vi.fn(),
  assignRoleAction: vi.fn(),
  assignBranchAction: vi.fn(),
  setMemberStatusAction: vi.fn(),
  revokeInvitationAction: (prev: unknown, fd: FormData) => revoke(prev, fd),
}));

import { PeopleManager } from "./people-manager";

const invite = (over: Partial<OrgInvitation> = {}): OrgInvitation => ({
  id: "inv-1",
  contactMasked: "+20•••37",
  channel: "phone",
  status: "pending",
  primaryBranchId: null,
  token: "t".repeat(48),
  expiresAt: "2027-01-06T00:00:00Z",
  acceptedAt: null,
  ...over,
});

const show = (invitations: OrgInvitation[]) =>
  renderWithI18n(<PeopleManager orgId="o1" orgName="Alpha" members={[]} invitations={invitations} branches={[]} />, "en");

beforeEach(() => vi.clearAllMocks());

describe("PeopleManager invitations", () => {
  it("cancels a pending invitation only after confirmation", async () => {
    show([invite()]);
    fireEvent.click(screen.getByRole("button", { name: en.org.invites.cancel }));
    expect(revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: en.org.invites.cancelConfirm }));
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
    expect(revoke.mock.calls[0]![1].get("invitationId")).toBe("inv-1");
  });

  it("offers no cancel control for an invitation that is no longer pending", () => {
    show([invite({ status: "expired" })]);
    expect(screen.queryByRole("button", { name: en.org.invites.cancel })).toBeNull();
  });
});
