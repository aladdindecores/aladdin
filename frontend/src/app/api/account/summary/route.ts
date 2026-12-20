import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { resolveBilingualText } from "@/lib/i18n/bilingual";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { accountBase } from "@/lib/workspace/account-base";
import { loadBusinessAccount } from "@/server/queries/business-account";
import { loadMyIdentity } from "@/server/queries/profile-identity";

export const dynamic = "force-dynamic";

/** What the header's account menu shows: the business for a business account, else the person. Never an auth identifier. */
export async function GET() {
  const identity = await loadMyIdentity();
  if (!identity) return respond(null, 401);
  // A failed business read only costs the greeting its business name.
  const business = await loadBusinessAccount().catch(() => null);
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return respond(
    {
      name: business ? resolveBilingualText(locale, business.name, business.nameAr, business.nameEn) : (identity.displayName ?? ""),
      avatarUrl: business ? business.logoUrl : identity.avatarUrl,
      addresses: isMarketplacePreviewEnabled(),
      base: await accountBase(),
      business: Boolean(business),
    },
    200,
  );
}

function respond(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
