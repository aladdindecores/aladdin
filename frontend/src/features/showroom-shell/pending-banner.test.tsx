import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PendingApprovalBanner } from "./pending-banner";

describe("PendingApprovalBanner", () => {
  it("points at the business account's own verification page", () => {
    render(<PendingApprovalBanner title="t" body="b" linkLabel="Track it" />);
    expect(screen.getByRole("link", { name: "Track it" }).getAttribute("href")).toBe("/showroom/verification");
  });
});
