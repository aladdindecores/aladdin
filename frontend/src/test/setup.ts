import "@testing-library/jest-dom/vitest";
import { vi, afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// The browser uploader calls this server action when a send fails (ADR-0032). Its module is server-only, which Next replaces
// with an RPC stub in the browser; tests get the same boundary. Its own behaviour is tested in media-release.test.ts.
vi.mock("@/server/actions/media-release", () => ({ releaseUploadAction: vi.fn(async () => ({ ok: true })) }));

// Pages and server actions build their links from the caller's module (`moduleBase`, ADR-0045), which reads the request's
// workspace. Tests that do not care which module they run in get the neutral `/b2b` base; module-base.test.ts uses the real one.
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: vi.fn(async () => "/b2b") }));
