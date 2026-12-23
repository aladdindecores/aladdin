// @vitest-environment happy-dom
import { act, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

describe("I18nProvider", () => {
  it("hydrates without a React error when the catalog arrives while the first render is waiting for it", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules();
    const { I18nProvider } = await import("./provider");
    const host = document.createElement("div");
    host.innerHTML = "<p>x</p>";
    const errors: string[] = [];
    const record = (error: unknown) => errors.push(String(error));
    // React reports this class of mistake on the console, not through the root callbacks.
    const consoleError = vi.spyOn(console, "error").mockImplementation(record);

    await act(async () => {
      startTransition(() => {
        hydrateRoot(
          host,
          <I18nProvider locale="en" dir="ltr">
            <p>x</p>
          </I18nProvider>,
          { onRecoverableError: record, onUncaughtError: record, onCaughtError: record },
        );
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    consoleError.mockRestore();
    expect(errors).toEqual([]);
    expect(host.textContent).toBe("x");
  });
});
