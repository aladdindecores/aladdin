import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { en } from "@/lib/i18n/messages/en";
import { ar } from "@/lib/i18n/messages/ar";
import type { ApplicationRow } from "@/lib/workspace/applications";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

const submit = vi.fn(async (..._a: unknown[]) => ({ ok: true as boolean, code: undefined as string | undefined }));
const abandon = vi.fn(async (..._a: unknown[]) => ({ ok: true as boolean, code: undefined as string | undefined }));
const names = vi.fn(async (..._a: unknown[]) => ({ ok: true as boolean, code: undefined as string | undefined }));
vi.mock("@/server/actions/organization-application", () => ({
  submitOrganizationApplication: (id: string) => submit(id),
  abandonOrganizationApplication: (id: string) => abandon(id),
  updateApplicationNames: (i: unknown) => names(i),
}));

import { ApplicationStatusSection } from "./application-center";
vi.mock("@/server/actions/organization-governance", () => ({ requestCoOwnerVerificationAction: vi.fn() }));

const row = (over: Partial<ApplicationRow>): ApplicationRow => ({
  organizationId: "o1",
  name: "Nile Office",
  orgType: "engineer",
  status: "draft",
  reason: null,
  submittedAt: null,
  decidedAt: null,
  canSubmit: false,
  canAbandon: false,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

const show = (r: ApplicationRow | null, locale: "en" | "ar" = "en") => renderWithI18n(<ApplicationStatusSection row={r} coOwners={[]} />, locale);

describe("ApplicationStatusSection", () => {
  it("shows the one business's approval status and no way to start another application", () => {
    const { container } = show(row({ status: "approved" }));
    expect(screen.getByRole("heading", { name: en.orgApplications.title })).toBeTruthy();
    expect(screen.getByText(en.orgApplications.status.approved)).toBeTruthy();
    expect(container.querySelector('a[href="/business/new"]')).toBeNull();
    expect(screen.queryByTestId("not-a-workspace-note")).toBeNull();
  });

  it("renders nothing for someone who has no application and no ownership claim", () => {
    const { container } = show(null);
    expect(container.textContent).toBe("");
  });

  it("a needs-changes application shows the reviewer note and resubmits", async () => {
    show(row({ status: "needs_changes", reason: "Add a branch address.", canSubmit: true, canAbandon: true }));
    expect(screen.getByTestId("reviewer-note").textContent).toContain("Add a branch address.");
    fireEvent.click(screen.getByRole("button", { name: en.orgApplications.actions.resubmit }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("o1"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("a rejected application can be abandoned only after confirmation, and keeps its reason visible", async () => {
    show(row({ status: "rejected", reason: "Licence missing.", canAbandon: true }));
    expect(screen.getByTestId("reviewer-note").textContent).toContain("Licence missing.");
    expect(screen.queryByRole("button", { name: en.orgApplications.actions.resubmit })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en.orgApplications.actions.abandon }));
    expect(abandon).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: en.orgApplications.actions.abandonYes }));
    await waitFor(() => expect(abandon).toHaveBeenCalledWith("o1"));
  });

  it("an application awaiting review has neither submit nor abandon, and says it is under review", () => {
    show(row({ status: "pending_review" }));
    expect(screen.queryByRole("button", { name: en.orgApplications.actions.submit })).toBeNull();
    expect(screen.queryByRole("button", { name: en.orgApplications.actions.abandon })).toBeNull();
    expect(screen.getByTestId("not-a-workspace-note").textContent).toBe(en.orgApplications.notWorkspace);
  });

  it("a server refusal is shown as the specific reason", async () => {
    submit.mockResolvedValueOnce({ ok: false, code: "orgApplications.error.additional_pending" });
    show(row({ status: "draft", canSubmit: true }));
    fireEvent.click(screen.getByRole("button", { name: en.orgApplications.actions.submit }));
    await waitFor(() => expect(screen.getByText(en.orgApplications.error.additional_pending)).toBeTruthy());
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders in Arabic", () => {
    show(row({ status: "pending_review" }), "ar");
    expect(screen.getByRole("heading", { name: ar.orgApplications.title })).toBeTruthy();
  });
});
