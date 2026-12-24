import { afterEach, describe, expect, it, vi } from "vitest";
import { isRefundPolicyVisible } from "./public-flags";

afterEach(() => vi.unstubAllEnvs());

describe("isRefundPolicyVisible", () => {
  it.each([
    ["production", "production", false],
    ["production", undefined, false],
    ["production", "staging", true],
    ["development", undefined, true],
  ])("NODE_ENV %s with app env %s is %s", (node, app, expected) => {
    vi.stubEnv("NODE_ENV", node);
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", app);
    expect(isRefundPolicyVisible()).toBe(expected);
  });
});
