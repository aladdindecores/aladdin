import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { ar } from "@/lib/i18n/messages/ar";
import type { InvitationView } from "@/server/queries/invitations";

vi.mock("@/server/actions/invitations", () => ({ acceptInvitation: vi.fn() }));

import { InvitePanel } from "./invite-panel";

const view = {
  status: "pending",
  channel: "phone",
  organizationName: "Alpha",
  contactMasked: "+20•••37",
  matchesCaller: false,
} as InvitationView;

describe("InvitePanel contact line", () => {
  it("isolates only the number, so the Arabic sentence keeps its own direction", () => {
    renderWithI18n(<InvitePanel view={view} token={"t".repeat(48)} isSignedIn />, "ar");
    const expected = ar.invite.forPhone.replace("{phone}", "\u2066+20•••37\u2069");
    const line = screen.getByText(expected, { normalizer: (s) => s });
    expect(line.closest('[dir="ltr"]')).toBeNull();
  });
});
