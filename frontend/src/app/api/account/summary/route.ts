import { NextResponse } from "next/server";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { loadMyIdentity } from "@/server/queries/profile-identity";

export const dynamic = "force-dynamic";

/** What the header's account menu shows about the caller: their own name and picture only, never an auth identifier. */
export async function GET() {
  const identity = await loadMyIdentity();
  return NextResponse.json(
    identity ? { name: identity.displayName ?? "", avatarUrl: identity.avatarUrl, addresses: isMarketplacePreviewEnabled() } : null,
    { status: identity ? 200 : 401, headers: { "Cache-Control": "private, no-store" } },
  );
}
